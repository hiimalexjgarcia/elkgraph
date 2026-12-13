import type { Graph } from '../graph/graph'
import type { GraphHistory } from '../graph/graph-history'
import { exportGraphJson, parseGraphJson, type GraphImportResult } from '../graph/graph-serialization'
import type { GraphCanvas } from '../canvas/graph-canvas'

const maxImportFileSizeBytes = 5 * 1024 * 1024

/**
 * Lightweight, accessible modal controller compatible with Bootstrap's
 * `.modal.fade` / `.modal-backdrop` CSS without importing Bootstrap's JS.
 */
export class EditorModal {
  private backdrop?: HTMLElement
  private returnFocusTarget: HTMLElement | null = null
  private openListeners?: AbortController
  private disposed = false

  constructor(private readonly element: HTMLElement) {}

  get isOpen(): boolean {
    return this.element.classList.contains('show')
  }

  show(): void {
    if (this.disposed) {
      return
    }
    if (this.isOpen) {
      this.element.focus?.()
      return
    }

    const active = typeof document !== 'undefined' ? document.activeElement : null
    this.returnFocusTarget = typeof HTMLElement !== 'undefined' && active instanceof HTMLElement
      ? active
      : null

    if (typeof document !== 'undefined' && document.body) {
      const backdrop = document.createElement('div')
      backdrop.className = 'modal-backdrop fade show'
      document.body.appendChild(backdrop)
      this.backdrop = backdrop
    }

    this.element.style.display = 'block'
    this.element.setAttribute('role', 'dialog')
    this.element.setAttribute('aria-modal', 'true')
    this.element.removeAttribute('aria-hidden')
    this.element.classList.add('show')

    const listeners = new AbortController()
    this.openListeners = listeners
    this.element.addEventListener('click', (event) => {
      if (event.target === this.element) {
        this.hide()
        return
      }
      const target = event.target
      if (typeof Element !== 'undefined' && target instanceof Element && target.closest('[data-bs-dismiss="modal"]')) {
        this.hide()
      }
    }, { signal: listeners.signal })

    if (typeof document !== 'undefined') {
      document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          this.hide()
        }
      }, { signal: listeners.signal })
    }

    this.element.focus?.()
  }

  hide(restoreFocus = true): void {
    this.openListeners?.abort()
    this.openListeners = undefined
    this.element.classList.remove('show')
    this.element.style.display = 'none'
    this.element.setAttribute('aria-hidden', 'true')
    this.element.removeAttribute('aria-modal')
    this.backdrop?.remove()
    this.backdrop = undefined
    if (restoreFocus && this.returnFocusTarget?.isConnected) {
      this.returnFocusTarget.focus?.()
    }
    this.returnFocusTarget = null
  }

  dispose(): void {
    if (this.disposed) {
      return
    }
    this.disposed = true
    this.hide(false)
  }
}

export interface GraphImportExportElements {
  viewport: HTMLDivElement
  exportGraphButton: HTMLButtonElement | null
  importGraphButton: HTMLButtonElement | null
  showGraphButton: HTMLButtonElement | null
  emptyImportButton: HTMLButtonElement | null
  importGraphInput: HTMLInputElement | null
  graphDump: HTMLElement | null
  graphModalElement: HTMLElement | null
  copyGraphJsonButton: HTMLButtonElement | null
  downloadGraphJsonButton: HTMLButtonElement | null
  importGraphFileButton: HTMLButtonElement | null
  importGraphJsonButton: HTMLButtonElement | null
  graphImportError: HTMLElement | null
}

export interface GraphImportExportControllerOptions {
  graph: Graph
  canvas: GraphCanvas
  history: GraphHistory
  elements: GraphImportExportElements
  exportFilename?: string
  onBeforeImport: () => void
  onStatus: (message: string, options?: { transient?: boolean }) => void
  isDisposed: () => boolean
}

/**
 * Manages JSON graph export, file/text/drag-and-drop import, and the JSON modal.
 */
export class GraphImportExportController {
  private readonly modal: EditorModal | null
  private readonly exportFilename: string
  private fileDragDepth = 0

  constructor(private readonly options: GraphImportExportControllerOptions) {
    this.exportFilename = options.exportFilename ?? 'graph.json'
    this.modal = options.elements.graphModalElement
      ? new EditorModal(options.elements.graphModalElement)
      : null
  }

  get isModalOpen(): boolean {
    return Boolean(this.modal?.isOpen)
  }

  mount(signal: AbortSignal): void {
    const {
      viewport,
      exportGraphButton,
      importGraphButton,
      showGraphButton,
      emptyImportButton,
      importGraphInput,
      graphDump,
      copyGraphJsonButton,
      downloadGraphJsonButton,
      importGraphFileButton,
      importGraphJsonButton,
    } = this.options.elements

    exportGraphButton?.addEventListener('click', () => this.downloadGraph(), { signal })
    importGraphButton?.addEventListener('click', () => this.triggerFileImport(), { signal })
    showGraphButton?.addEventListener('click', () => this.openModal(), { signal })
    emptyImportButton?.addEventListener('click', () => this.triggerFileImport(), { signal })

    copyGraphJsonButton?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(this.getGraphDumpText())
        this.options.onStatus('Graph JSON copied.', { transient: true })
      } catch {
        this.options.onStatus('Could not copy graph JSON.', { transient: true })
      }
    }, { signal })
    downloadGraphJsonButton?.addEventListener('click', () => this.downloadGraph(), { signal })
    importGraphFileButton?.addEventListener('click', () => this.triggerFileImport(), { signal })
    importGraphJsonButton?.addEventListener('click', () => {
      void this.handleModalJsonImport()
    }, { signal })

    importGraphInput?.addEventListener('change', () => {
      const file = importGraphInput.files?.[0]
      // Clear immediately so importing the same file again still fires `change`.
      importGraphInput.value = ''
      if (file) {
        void this.handleFileImport(file)
      }
    }, { signal })

    if (typeof HTMLTextAreaElement !== 'undefined' && graphDump instanceof HTMLTextAreaElement) {
      graphDump.addEventListener('input', () => {
        this.setImportError('')
      }, { signal })
    }

    const hasTransferFiles = (event: DragEvent): boolean =>
      Array.from(event.dataTransfer?.types ?? []).includes('Files')

    viewport.addEventListener('dragenter', (event) => {
      if (!hasTransferFiles(event)) {
        return
      }
      event.preventDefault()
      this.fileDragDepth += 1
      viewport.classList.add('graph-viewport--drop-target')
    }, { signal })
    viewport.addEventListener('dragover', (event) => {
      if (!hasTransferFiles(event)) {
        return
      }
      event.preventDefault()
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = 'copy'
      }
      viewport.classList.add('graph-viewport--drop-target')
    }, { signal })
    viewport.addEventListener('dragleave', (event) => {
      if (!hasTransferFiles(event)) {
        return
      }
      this.fileDragDepth = Math.max(0, this.fileDragDepth - 1)
      if (this.fileDragDepth === 0) {
        viewport.classList.remove('graph-viewport--drop-target')
      }
    }, { signal })
    viewport.addEventListener('drop', (event) => {
      if (!hasTransferFiles(event)) {
        return
      }
      event.preventDefault()
      this.fileDragDepth = 0
      viewport.classList.remove('graph-viewport--drop-target')
      const file = event.dataTransfer?.files?.[0]
      if (file) {
        void this.handleFileImport(file)
      }
    }, { signal })
  }

  openModal(): void {
    if (!this.modal) {
      return
    }
    this.setGraphDumpText(this.exportJson())
    this.setImportError('')
    this.modal.show()
  }

  exportJson(): string {
    return exportGraphJson(this.options.graph)
  }

  downloadGraph(filename = this.exportFilename): void {
    const blob = new Blob([this.exportJson()], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    link.style.display = 'none'
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    this.options.onStatus('Graph exported.', { transient: true })
  }

  async importGraphJson(text: string): Promise<GraphImportResult> {
    const result = parseGraphJson(text)
    if (!result.ok) {
      return result
    }

    this.options.onBeforeImport()

    const before = this.options.history.capture()
    this.options.graph.replace(result.data.nodes, result.data.edges)
    this.options.history.commit('Import graph', 'Previous graph restored.', before)

    try {
      await this.options.canvas.render()
    } catch (error) {
      console.error(error)
      this.options.onStatus('Graph imported, but the canvas could not be rendered.')
      return result
    }

    if (!this.options.isDisposed()) {
      if (this.options.graph.nodes.length > 0) {
        this.options.canvas.fitToScreen()
      }
      const nodeCount = result.data.nodes.length
      const edgeCount = result.data.edges.length
      const nodeWord = nodeCount === 1 ? 'node' : 'nodes'
      const edgeWord = edgeCount === 1 ? 'edge' : 'edges'
      const statusMessage = nodeCount === 0
        ? 'Imported empty graph.'
        : `Imported ${nodeCount} ${nodeWord} and ${edgeCount} ${edgeWord}.`
      // Set status after fitToScreen() so zoom feedback does not overwrite it.
      this.options.onStatus(statusMessage, { transient: true })
    }

    return result
  }

  async importGraphFile(file: File): Promise<GraphImportResult> {
    if (file.size > maxImportFileSizeBytes) {
      return { ok: false, error: 'File is too large to import (max 5 MB).' }
    }

    let text: string
    try {
      text = await file.text()
    } catch {
      return { ok: false, error: 'Could not read the selected file.' }
    }

    return this.importGraphJson(text)
  }

  dispose(): void {
    this.fileDragDepth = 0
    this.options.elements.viewport.classList.remove('graph-viewport--drop-target')
    this.modal?.dispose()
  }

  private triggerFileImport(): void {
    this.options.elements.importGraphInput?.click()
  }

  private async handleFileImport(file: File): Promise<void> {
    const result = await this.importGraphFile(file)
    if (result.ok) {
      this.setImportError('')
      if (this.isModalOpen) {
        this.modal?.hide()
      }
      return
    }

    if (this.isModalOpen) {
      this.setImportError(result.error)
    } else {
      this.options.onStatus(`Import failed: ${result.error}`)
    }
  }

  private async handleModalJsonImport(): Promise<void> {
    const result = await this.importGraphJson(this.getGraphDumpText())
    if (result.ok) {
      this.setImportError('')
      this.modal?.hide()
      return
    }
    this.setImportError(result.error)
  }

  private getGraphDumpText(): string {
    const graphDump = this.options.elements.graphDump
    if (!graphDump) {
      return ''
    }
    return typeof HTMLTextAreaElement !== 'undefined' && graphDump instanceof HTMLTextAreaElement
      ? graphDump.value
      : (graphDump.textContent ?? '')
  }

  private setGraphDumpText(value: string): void {
    const graphDump = this.options.elements.graphDump
    if (!graphDump) {
      return
    }
    if (typeof HTMLTextAreaElement !== 'undefined' && graphDump instanceof HTMLTextAreaElement) {
      graphDump.value = value
    } else {
      graphDump.textContent = value
    }
  }

  private setImportError(message: string): void {
    const errorEl = this.options.elements.graphImportError
    if (!errorEl) {
      return
    }
    errorEl.textContent = message
    errorEl.hidden = message.length === 0
  }
}
