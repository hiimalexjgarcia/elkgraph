import type { Graph } from 'elkgraph'
import type { TaskNode } from './task-graph'
import { buildTaskMarkdownItems, formatTaskGraphMarkdown } from './task-markdown'

const statusDurationMs = 2200

const nonTextInputTypes = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
])

function isEditableEvent(event: KeyboardEvent): boolean {
  const path = typeof event.composedPath === 'function' ? event.composedPath() : []
  return path.some((entry) => {
    if (typeof HTMLInputElement !== 'undefined' && entry instanceof HTMLInputElement) {
      return !nonTextInputTypes.has((entry.type || 'text').toLowerCase())
    }
    if (typeof HTMLTextAreaElement !== 'undefined' && entry instanceof HTMLTextAreaElement) {
      return true
    }
    return typeof HTMLElement !== 'undefined' && entry instanceof HTMLElement && entry.isContentEditable
  })
}

export type MarkdownViewMode = 'source' | 'preview'

/** Configuration for the demo's topological Markdown viewer modal. */
export interface TaskMarkdownModalOptions {
  root: HTMLElement
  graph: Graph<TaskNode>
  title?: string
  filename?: string
}

/**
 * Demo-only modal that displays the current `TaskGraph` as topologically ordered
 * Markdown, with a raw source / rendered preview toggle, copy, and `.md` download.
 */
export class TaskMarkdownModal {
  private readonly root: HTMLElement
  private readonly graph: Graph<TaskNode>
  private readonly title: string
  private readonly filename: string

  private mounted = false
  private disposed = false
  private viewMode: MarkdownViewMode = 'source'
  private currentMarkdown = ''

  private showButton?: HTMLButtonElement
  private shortcutEntry?: HTMLLIElement
  private modalEl?: HTMLDivElement
  private sourceTextarea?: HTMLTextAreaElement
  private previewContainer?: HTMLDivElement
  private sourceToggleBtn?: HTMLButtonElement
  private previewToggleBtn?: HTMLButtonElement
  private statusEl?: HTMLSpanElement

  private backdropEl?: HTMLElement
  private returnFocusTarget: HTMLElement | null = null
  private mountListeners?: AbortController
  private openListeners?: AbortController
  private statusTimer?: number

  constructor(options: TaskMarkdownModalOptions) {
    this.root = options.root
    this.graph = options.graph
    this.title = options.title?.trim() || 'Task graph'
    this.filename = options.filename?.trim() || 'task-graph.md'
  }

  get isOpen(): boolean {
    return Boolean(this.modalEl?.classList.contains('show'))
  }

  mount(): void {
    if (this.disposed || this.mounted) {
      return
    }
    this.mounted = true

    const listeners = new AbortController()
    this.mountListeners = listeners
    const { signal } = listeners

    this.injectToolbarButton(signal)
    this.injectShortcutEntry()
    this.injectModal(signal)

    if (typeof document !== 'undefined') {
      document.addEventListener('keydown', (event) => this.handleKeydown(event), { signal })
    }
  }

  open(): void {
    if (this.disposed || !this.mounted || !this.modalEl) {
      return
    }

    this.refresh(true)
    this.setStatus('')

    if (this.isOpen) {
      this.modalEl.focus()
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
      this.backdropEl = backdrop
    }

    this.modalEl.style.display = 'block'
    this.modalEl.setAttribute('role', 'dialog')
    this.modalEl.setAttribute('aria-modal', 'true')
    this.modalEl.removeAttribute('aria-hidden')
    this.modalEl.classList.add('show')

    const openListeners = new AbortController()
    this.openListeners = openListeners
    const modalEl = this.modalEl

    modalEl.addEventListener('click', (event) => {
      if (event.target === modalEl) {
        this.close()
        return
      }
      const target = event.target
      if (typeof Element !== 'undefined' && target instanceof Element && target.closest('[data-bs-dismiss="modal"]')) {
        this.close()
      }
    }, { signal: openListeners.signal })

    if (typeof document !== 'undefined') {
      document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          this.close()
        }
      }, { signal: openListeners.signal })
    }

    modalEl.focus()
  }

  close(restoreFocus = true): void {
    this.openListeners?.abort()
    this.openListeners = undefined
    if (this.modalEl) {
      this.modalEl.classList.remove('show')
      this.modalEl.style.display = 'none'
      this.modalEl.setAttribute('aria-hidden', 'true')
      this.modalEl.removeAttribute('aria-modal')
    }
    this.backdropEl?.remove()
    this.backdropEl = undefined
    if (restoreFocus && this.returnFocusTarget?.isConnected) {
      this.returnFocusTarget.focus()
    }
    this.returnFocusTarget = null
  }

  setViewMode(mode: MarkdownViewMode): void {
    this.viewMode = mode
    const isSource = mode === 'source'
    if (this.sourceTextarea) {
      this.sourceTextarea.hidden = !isSource
    }
    if (this.previewContainer) {
      this.previewContainer.hidden = isSource
    }
    if (this.sourceToggleBtn) {
      this.sourceToggleBtn.classList.toggle('active', isSource)
      this.sourceToggleBtn.setAttribute('aria-pressed', String(isSource))
    }
    if (this.previewToggleBtn) {
      this.previewToggleBtn.classList.toggle('active', !isSource)
      this.previewToggleBtn.setAttribute('aria-pressed', String(!isSource))
    }
  }

  refresh(force = false): void {
    if (this.disposed || (!force && !this.isOpen)) {
      return
    }

    const markdown = formatTaskGraphMarkdown(this.graph, { title: this.title })
    this.currentMarkdown = markdown
    if (this.sourceTextarea) {
      this.sourceTextarea.value = markdown
    }

    this.renderPreview()
  }

  dispose(): void {
    if (this.disposed) {
      return
    }
    this.disposed = true
    this.close(false)
    window.clearTimeout(this.statusTimer)
    this.statusTimer = undefined
    this.mountListeners?.abort()
    this.mountListeners = undefined
    this.showButton?.remove()
    this.showButton = undefined
    this.shortcutEntry?.remove()
    this.shortcutEntry = undefined
    this.modalEl?.remove()
    this.modalEl = undefined
  }

  private injectToolbarButton(signal: AbortSignal): void {
    const toolbar = this.root.querySelector<HTMLElement>('.graph-toolbar')
    if (!toolbar) {
      return
    }

    const button = document.createElement('button')
    button.id = 'show-markdown'
    button.type = 'button'
    button.className = 'btn btn-sm btn-outline-secondary'
    button.setAttribute('aria-label', 'Task graph Markdown')
    button.setAttribute('aria-keyshortcuts', 'M')
    button.setAttribute('aria-haspopup', 'dialog')
    button.setAttribute('aria-controls', 'task-markdown-modal')
    button.title = 'View task graph Markdown (M)'
    button.innerHTML = '<i class="bi bi-markdown" aria-hidden="true"></i>'
    button.addEventListener('click', () => this.open(), { signal })

    const showGraphButton = this.root.querySelector<HTMLElement>('[data-graph-role="show-graph"], #show-graph')
    if (showGraphButton && showGraphButton.parentElement === toolbar) {
      showGraphButton.insertAdjacentElement('afterend', button)
    } else {
      toolbar.appendChild(button)
    }
    this.showButton = button
  }

  private injectShortcutEntry(): void {
    const shortcutsList = this.root.querySelector<HTMLUListElement>(
      '[data-graph-role="shortcuts"] .graph-shortcuts__list, #graph-shortcuts .graph-shortcuts__list',
    )
    if (!shortcutsList) {
      return
    }

    const li = document.createElement('li')
    const kbd = document.createElement('kbd')
    kbd.textContent = 'M'
    li.append(kbd, ' View task graph Markdown')

    const jsonItem = Array.from(shortcutsList.children).find((child) => {
      const key = child.querySelector('kbd')?.textContent?.trim()
      return key === 'G'
    })

    if (jsonItem) {
      jsonItem.insertAdjacentElement('afterend', li)
    } else {
      shortcutsList.appendChild(li)
    }
    this.shortcutEntry = li
  }

  private injectModal(signal: AbortSignal): void {
    const modal = document.createElement('div')
    modal.id = 'task-markdown-modal'
    modal.className = 'modal fade graph-modal task-markdown-modal'
    modal.tabIndex = -1
    modal.setAttribute('aria-labelledby', 'task-markdown-modal-title')
    modal.setAttribute('aria-hidden', 'true')
    modal.innerHTML = `
      <div class="modal-dialog modal-dialog-scrollable modal-lg">
        <div class="modal-content">
          <div class="modal-header">
            <h2 id="task-markdown-modal-title" class="modal-title fs-5"></h2>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
          </div>
          <div class="modal-body">
            <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-2">
              <p class="small text-secondary mb-0">Tasks ordered topologically with dependencies.</p>
              <div class="btn-group btn-group-sm task-markdown-view-toggle" role="group" aria-label="Markdown view mode">
                <button type="button" class="btn btn-outline-secondary active" data-markdown-view="source" aria-pressed="true">Markdown</button>
                <button type="button" class="btn btn-outline-secondary" data-markdown-view="preview" aria-pressed="false">Preview</button>
              </div>
            </div>
            <label for="task-markdown-source" class="visually-hidden">Task graph Markdown</label>
            <textarea id="task-markdown-source" class="form-control font-monospace graph-json-editor task-markdown-source" rows="14" readonly spellcheck="false"></textarea>
            <div id="task-markdown-preview" class="task-markdown-preview" hidden></div>
          </div>
          <div class="modal-footer flex-wrap gap-2">
            <div class="d-flex flex-wrap align-items-center gap-2 me-auto">
              <button id="copy-task-markdown" type="button" class="btn btn-sm btn-outline-secondary">
                <i class="bi bi-clipboard" aria-hidden="true"></i>
                Copy Markdown
              </button>
              <button id="download-task-markdown" type="button" class="btn btn-sm btn-outline-secondary">
                <i class="bi bi-download" aria-hidden="true"></i>
                Download .md
              </button>
              <span id="task-markdown-status" class="small text-secondary task-markdown-status" role="status" aria-live="polite"></span>
            </div>
            <button type="button" class="btn btn-sm btn-secondary" data-bs-dismiss="modal">Close</button>
          </div>
        </div>
      </div>
    `.trim()

    const titleEl = modal.querySelector<HTMLElement>('#task-markdown-modal-title')
    if (titleEl) {
      titleEl.textContent = `${this.title} Markdown`
    }

    this.sourceTextarea = modal.querySelector<HTMLTextAreaElement>('#task-markdown-source') ?? undefined
    this.previewContainer = modal.querySelector<HTMLDivElement>('#task-markdown-preview') ?? undefined
    this.sourceToggleBtn = modal.querySelector<HTMLButtonElement>('[data-markdown-view="source"]') ?? undefined
    this.previewToggleBtn = modal.querySelector<HTMLButtonElement>('[data-markdown-view="preview"]') ?? undefined
    this.statusEl = modal.querySelector<HTMLSpanElement>('#task-markdown-status') ?? undefined

    this.sourceToggleBtn?.addEventListener('click', () => this.setViewMode('source'), { signal })
    this.previewToggleBtn?.addEventListener('click', () => this.setViewMode('preview'), { signal })

    modal.querySelector<HTMLButtonElement>('#copy-task-markdown')?.addEventListener('click', () => {
      void this.copyMarkdown()
    }, { signal })
    modal.querySelector<HTMLButtonElement>('#download-task-markdown')?.addEventListener('click', () => {
      this.downloadMarkdown()
    }, { signal })

    this.root.appendChild(modal)
    this.modalEl = modal
    this.setViewMode(this.viewMode)
  }

  private renderPreview(): void {
    const container = this.previewContainer
    if (!container) {
      return
    }

    const items = buildTaskMarkdownItems(this.graph)
    const fragment = document.createDocumentFragment()

    const heading = document.createElement('h3')
    heading.className = 'task-markdown-preview__title'
    heading.textContent = this.title
    fragment.appendChild(heading)

    if (items.length === 0) {
      const empty = document.createElement('p')
      empty.className = 'task-markdown-preview__empty text-secondary mb-0'
      empty.textContent = 'No tasks yet.'
      fragment.appendChild(empty)
      container.replaceChildren(fragment)
      return
    }

    const list = document.createElement('ul')
    list.className = 'task-markdown-preview__list'

    for (const item of items) {
      const li = document.createElement('li')
      li.className = 'task-markdown-preview__item'
      if (item.completed) {
        li.classList.add('task-markdown-preview__item--complete')
      }

      const checkbox = document.createElement('input')
      checkbox.type = 'checkbox'
      checkbox.className = 'task-markdown-preview__checkbox'
      checkbox.disabled = true
      checkbox.checked = item.completed
      const statusLabel = item.completed
        ? 'complete'
        : item.progress > 0
          ? `${item.progress}% complete`
          : 'incomplete'
      checkbox.setAttribute('aria-label', `${item.label} (${statusLabel})`)

      const textWrap = document.createElement('span')
      textWrap.className = 'task-markdown-preview__text'

      const labelSpan = document.createElement('span')
      labelSpan.className = 'task-markdown-preview__label'
      labelSpan.textContent = item.label
      textWrap.appendChild(labelSpan)

      if (!item.completed && item.progress > 0) {
        const progressSpan = document.createElement('span')
        progressSpan.className = 'task-markdown-preview__progress'
        progressSpan.textContent = ` (${item.progress}% complete)`
        textWrap.appendChild(progressSpan)
      }

      if (item.dependencies.length > 0) {
        const depsSpan = document.createElement('span')
        depsSpan.className = 'task-markdown-preview__deps'
        depsSpan.textContent = ` (depends on: ${item.dependencies.join(', ')})`
        textWrap.appendChild(depsSpan)
      }

      li.append(checkbox, textWrap)
      list.appendChild(li)
    }

    fragment.appendChild(list)
    container.replaceChildren(fragment)
  }

  private async copyMarkdown(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.currentMarkdown)
      this.setStatus('Markdown copied.')
    } catch {
      this.setStatus('Could not copy Markdown.')
    }
  }

  private downloadMarkdown(): void {
    const blob = new Blob([`${this.currentMarkdown}\n`], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = this.filename
    link.style.display = 'none'
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    this.setStatus('Markdown downloaded.')
  }

  private setStatus(message: string): void {
    if (!this.statusEl) {
      return
    }
    this.statusEl.textContent = message
    window.clearTimeout(this.statusTimer)
    this.statusTimer = undefined
    if (message) {
      this.statusTimer = window.setTimeout(() => {
        this.statusTimer = undefined
        if (this.statusEl && this.statusEl.textContent === message) {
          this.statusEl.textContent = ''
        }
      }, statusDurationMs)
    }
  }

  private handleKeydown(event: KeyboardEvent): void {
    if (
      event.defaultPrevented
      || event.altKey
      || event.ctrlKey
      || event.metaKey
      || (event.key !== 'm' && event.key !== 'M')
    ) {
      return
    }

    if (isEditableEvent(event)) {
      return
    }

    if (
      this.isOpen
      || Boolean(document.querySelector('.modal.show, .dropdown-menu[role="menu"]:not([hidden])'))
    ) {
      return
    }

    event.preventDefault()
    this.open()
  }
}
