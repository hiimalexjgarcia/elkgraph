import type { GraphCanvas } from '../canvas/graph-canvas'
import { isEditablePath } from '../dom/interaction'
import { readStoredShortcutsVisible, writeStoredShortcutsVisible } from '../dom/storage'
import type { GraphClipboard } from './clipboard'
import type { GraphClipboardActions } from './clipboard-actions'
import type { ResolvedEditorLabels } from './editor-labels'
import type { GraphSelectionController } from './selection-controller'

export interface GraphShortcutsControllerOptions {
  shortcutsPanel: HTMLElement | null
  toggleShortcutsButton: HTMLButtonElement | null
  closeShortcutsButton: HTMLButtonElement | null
  labels: ResolvedEditorLabels
  selection: GraphSelectionController
  clipboard: GraphClipboard
  clipboardActions: GraphClipboardActions
  canvas: GraphCanvas
  isOverlayOpen: () => boolean
  onToggleAddNode: () => void
  onCancelPendingAddNode: () => boolean
  onUndo: () => void
  onRedo: () => void
  onSelectAll: () => void
  onOpenJsonModal: () => void
  onFocusAddNode: () => void
  onCutSelection: () => void
  onStatus: (message: string, options?: { transient?: boolean }) => void
  isDisposed: () => boolean
}

/**
 * Manages global keyboard shortcuts, browser paste events (with in-memory
 * fallback), and the toggleable shortcuts help panel.
 */
export class GraphShortcutsController {
  private pasteHandledByEvent = false
  private pasteFallbackTimer?: number

  constructor(private readonly options: GraphShortcutsControllerOptions) {}

  mount(signal: AbortSignal): void {
    const { shortcutsPanel, toggleShortcutsButton, closeShortcutsButton } = this.options
    toggleShortcutsButton?.addEventListener('click', () => this.togglePanel(), { signal })
    closeShortcutsButton?.addEventListener('click', () => this.setPanelVisible(false), { signal })

    // Import versioned payloads pasted from another tab, or fall back to the
    // in-memory clipboard when the system payload is unrelated or unavailable.
    document.addEventListener('paste', (event) => this.handlePasteEvent(event), { signal })
    document.addEventListener('keydown', (event) => this.handleGlobalKeydown(event), { signal })

    if (shortcutsPanel) {
      const stored = readStoredShortcutsVisible()
      const isSmall = window.matchMedia('(max-width: 767px)').matches
      // Touch-first devices and fresh desktop sessions start with the panel
      // closed; users can open it anytime with ? or the toolbar button.
      const isTouchFirst = window.matchMedia('(hover: none), (pointer: coarse)').matches
      const visible = stored === true && !isSmall && !isTouchFirst
      this.setPanelVisible(visible)
    }
  }

  togglePanel(): void {
    const panel = this.options.shortcutsPanel
    if (panel) {
      this.setPanelVisible(panel.hidden)
    }
  }

  setPanelVisible(visible: boolean): void {
    const panel = this.options.shortcutsPanel
    if (!panel) {
      return
    }
    panel.hidden = !visible
    this.options.toggleShortcutsButton?.classList.toggle('active', visible)
    this.options.toggleShortcutsButton?.setAttribute('aria-expanded', String(visible))
    writeStoredShortcutsVisible(visible)
  }

  dispose(): void {
    window.clearTimeout(this.pasteFallbackTimer)
    this.pasteFallbackTimer = undefined
  }

  private handlePasteEvent(event: ClipboardEvent): void {
    if (isEditablePath(event.composedPath()) || this.options.isOverlayOpen()) {
      return
    }
    this.pasteHandledByEvent = true
    window.clearTimeout(this.pasteFallbackTimer)
    this.pasteFallbackTimer = undefined
    const text = event.clipboardData?.getData('text/plain')
    const imported = Boolean(text && this.options.clipboard.importText(text))
    if (!imported && !this.options.clipboard.hasContent) {
      this.options.onStatus('Nothing to paste.', { transient: true })
      return
    }
    event.preventDefault()
    void this.options.clipboardActions.paste()
  }

  private handleGlobalKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.altKey) {
      return
    }

    // Ignore when typing in a field. composedPath() pierces shadow DOM, so
    // the edit <input> inside a graph-node is detected (event.target would be
    // retargeted to the host).
    if (isEditablePath(event.composedPath())) {
      return
    }

    // Do not hijack keys while the modal or context menu is open; they own
    // their own keyboard handling (Escape, arrows, etc.).
    if (this.options.isOverlayOpen()) {
      return
    }

    if (event.ctrlKey || event.metaKey) {
      const key = event.key.toLowerCase()
      if (key === 'z') {
        event.preventDefault()
        if (event.shiftKey) {
          this.options.onRedo()
        } else {
          this.options.onUndo()
        }
        return
      }
      if (key === 'y' && !event.shiftKey) {
        event.preventDefault()
        this.options.onRedo()
        return
      }
      if (event.shiftKey) {
        return
      }
      if (key === 'a') {
        event.preventDefault()
        this.options.onSelectAll()
        return
      }
      if (key === 'c') {
        if (hasTextSelection()) {
          return
        }
        event.preventDefault()
        this.options.clipboardActions.copyNodes(this.options.selection.selectedNodeIds)
        return
      }
      if (key === 'x') {
        event.preventDefault()
        this.options.onCutSelection()
        return
      }
      if (key === 'v') {
        // Let the browser dispatch `paste` first so cross-tab clipboard data
        // wins; fall back to the in-memory clipboard if no `paste` arrives.
        this.pasteHandledByEvent = false
        window.clearTimeout(this.pasteFallbackTimer)
        this.pasteFallbackTimer = window.setTimeout(() => {
          this.pasteFallbackTimer = undefined
          if (!this.options.isDisposed() && !this.pasteHandledByEvent) {
            void this.options.clipboardActions.paste()
          }
        }, 0)
        return
      }
      if (key === 'd') {
        event.preventDefault()
        this.options.clipboardActions.duplicateNodes(this.options.selection.selectedNodeIds)
      }
      return
    }

    switch (event.key) {
      case 'n':
      case 'N':
        event.preventDefault()
        this.options.onToggleAddNode()
        break
      case 'Delete':
      case 'Backspace':
        event.preventDefault()
        this.options.selection.deleteSelection()
        this.options.onFocusAddNode()
        break
      case 'e':
      case 'E':
        event.preventDefault()
        this.options.selection.editSelection()
        break
      case 'c':
      case 'C':
        event.preventDefault()
        if (!this.options.selection.selectedNodeId) {
          this.options.onStatus(
            this.options.selection.selectionType === 'node'
              ? `Select a single ${this.options.labels.item} to connect.`
              : `Select a ${this.options.labels.item} first, then press C to connect.`,
            { transient: true },
          )
          break
        }
        this.options.selection.toggleConnectMode()
        break
      case 'f':
      case 'F':
        event.preventDefault()
        this.options.canvas.fitToScreen()
        this.options.onStatus('Fit graph to view.', { transient: true })
        break
      case '+':
      case '=':
        event.preventDefault()
        this.options.canvas.zoomIn()
        break
      case '-':
        event.preventDefault()
        this.options.canvas.zoomOut()
        break
      case 'g':
      case 'G':
        event.preventDefault()
        this.options.onOpenJsonModal()
        break
      case 'Escape':
        if (this.options.onCancelPendingAddNode()) {
          break
        }
        if (this.options.selection.cancelConnectMode()) {
          break
        }
        if (this.options.shortcutsPanel && !this.options.shortcutsPanel.hidden) {
          this.setPanelVisible(false)
          break
        }
        this.options.selection.clear()
        this.options.onStatus('Selection cleared.', { transient: true })
        break
      case '?':
        event.preventDefault()
        this.togglePanel()
        break
      default:
        break
    }
  }
}

function hasTextSelection(): boolean {
  const selection = window.getSelection()
  return Boolean(selection && !selection.isCollapsed && selection.toString().trim().length > 0)
}
