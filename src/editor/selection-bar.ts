export type SelectionBarAction =
  | 'undo'
  | 'redo'
  | 'edit'
  | 'copy'
  | 'cut'
  | 'paste'
  | 'insert'
  | 'delete'
  | 'add'

export interface SelectionBarState {
  selectionType?: 'node' | 'edge'
  selectedNodeCount?: number
  canUndo: boolean
  canRedo: boolean
  undoCount?: number
  redoCount?: number
  undoLabel?: string
  redoLabel?: string
  hasClipboard: boolean
  clipboardKind?: 'copy' | 'cut'
  clipboardSummary?: string
  pendingAddNode: boolean
  editingLabel: boolean
}

export interface SelectionBarButtonState {
  visible: boolean
  disabled: boolean
  pressed?: boolean
  label: string
}

export interface SelectionBarViewModel {
  visible: boolean
  buttons: Record<SelectionBarAction, SelectionBarButtonState>
}

const knownActions = new Set<SelectionBarAction>([
  'undo',
  'redo',
  'edit',
  'copy',
  'cut',
  'paste',
  'insert',
  'delete',
  'add',
])

function isSelectionBarAction(value: string | undefined): value is SelectionBarAction {
  return value !== undefined && knownActions.has(value as SelectionBarAction)
}

/**
 * Pure state-to-view-model mapping for the touch contextual bottom action bar.
 *
 * Hides while an inline label input is open so it never competes with mobile
 * soft keyboards, and collapses to history/clipboard/add actions when nothing
 * is selected.
 */
export function computeSelectionBarState(state: SelectionBarState): SelectionBarViewModel {
  const hasNode = state.selectionType === 'node'
  const hasEdge = state.selectionType === 'edge'
  const isMultiNode = hasNode && (state.selectedNodeCount ?? 1) > 1
  const pasteLabel = hasEdge
    ? state.clipboardSummary ? `Paste ${state.clipboardSummary} on edge` : 'Paste on edge'
    : state.clipboardSummary ? `Paste ${state.clipboardSummary}` : 'Paste'
  const deleteLabel = hasEdge
    ? 'Delete edge'
    : isMultiNode ? `Delete ${state.selectedNodeCount} items` : 'Delete'
  const visible = !state.editingLabel && (
    state.selectionType !== undefined
    || state.hasClipboard
    || state.canUndo
    || state.canRedo
    || state.pendingAddNode
  )

  return {
    visible,
    buttons: {
      undo: {
        visible: true,
        disabled: !state.canUndo,
        label: state.canUndo && state.undoLabel
          ? `Undo ${state.undoLabel.toLowerCase()}`
          : 'Undo',
      },
      redo: {
        visible: true,
        disabled: !state.canRedo,
        label: state.canRedo && state.redoLabel
          ? `Redo ${state.redoLabel.toLowerCase()}`
          : 'Redo',
      },
      edit: {
        visible: hasNode && !isMultiNode,
        disabled: false,
        label: 'Edit label',
      },
      copy: {
        visible: hasNode,
        disabled: false,
        label: 'Copy',
      },
      cut: {
        visible: hasNode,
        disabled: false,
        label: 'Cut',
      },
      insert: {
        visible: hasEdge,
        disabled: false,
        label: 'Insert node',
      },
      paste: {
        visible: hasNode || state.hasClipboard,
        disabled: !state.hasClipboard,
        label: pasteLabel,
      },
      delete: {
        visible: hasNode || hasEdge,
        disabled: false,
        label: deleteLabel,
      },
      add: {
        visible: state.selectionType === undefined && (state.hasClipboard || state.pendingAddNode),
        disabled: false,
        pressed: state.pendingAddNode,
        label: state.pendingAddNode ? 'Cancel add' : 'Add',
      },
    },
  }
}

interface ButtonDefaults {
  title: string | null
  ariaLabel: string | null
}

/**
 * Contextual bottom action bar controller for touch/mobile devices.
 *
 * Binds `[data-selection-action]` buttons inside a consumer-supplied toolbar
 * element and updates their visibility, disabled state, pressed state, and
 * accessible labels from `SelectionBarState`.
 */
export class GraphSelectionBar {
  private readonly buttons = new Map<SelectionBarAction, HTMLButtonElement>()
  private readonly defaults = new Map<SelectionBarAction, ButtonDefaults>()
  private listeners?: AbortController
  private disposed = false

  constructor(
    private readonly element: HTMLElement,
    private readonly onAction: (action: SelectionBarAction) => void,
  ) {
    element.querySelectorAll<HTMLButtonElement>('[data-selection-action]').forEach((button) => {
      const action = button.dataset.selectionAction
      if (!isSelectionBarAction(action)) {
        return
      }
      this.buttons.set(action, button)
      this.defaults.set(action, {
        title: button.getAttribute('title'),
        ariaLabel: button.getAttribute('aria-label'),
      })
    })
  }

  mount(): void {
    if (this.disposed) {
      throw new Error('Cannot mount a disposed graph selection bar')
    }
    if (this.listeners) {
      return
    }
    const listeners = new AbortController()
    this.listeners = listeners
    this.element.addEventListener('click', (event) => {
      const target = event.target
      if (!(target instanceof Element)) {
        return
      }
      const button = target.closest<HTMLButtonElement>('[data-selection-action]')
      if (!button || !this.element.contains(button) || button.disabled) {
        return
      }
      const action = button.dataset.selectionAction
      if (!isSelectionBarAction(action) || this.buttons.get(action) !== button) {
        return
      }

      const wasFocused = document.activeElement === button
      this.onAction(action)
      if (wasFocused && (button.hidden || button.disabled)) {
        const siblingAction: SelectionBarAction = action === 'undo' ? 'redo' : 'undo'
        const fallback = this.buttons.get(siblingAction)
        if (fallback && !fallback.hidden && !fallback.disabled && !this.element.hidden) {
          fallback.focus()
        }
      }
    }, { signal: listeners.signal })
  }

  update(state: SelectionBarState): void {
    const view = computeSelectionBarState(state)
    this.element.hidden = !view.visible

    for (const [action, button] of this.buttons) {
      const buttonState = view.buttons[action]
      button.hidden = !buttonState.visible
      button.disabled = buttonState.disabled

      if (action === 'undo' || action === 'redo') {
        button.title = buttonState.label
        button.setAttribute('aria-label', buttonState.label)
        const count = action === 'undo' ? (state.undoCount ?? 0) : (state.redoCount ?? 0)
        if (count > 0) {
          button.dataset.badge = String(count)
        } else {
          delete button.dataset.badge
        }
        continue
      }

      const defaults = this.defaults.get(action)
      if (action === 'paste' || action === 'delete') {
        const dynamic = action === 'paste'
          ? state.selectionType === 'edge' || Boolean(state.clipboardSummary)
          : state.selectionType === 'edge'
            || (state.selectionType === 'node' && (state.selectedNodeCount ?? 1) > 1)
        button.title = dynamic ? buttonState.label : (defaults?.title ?? buttonState.label)
        button.setAttribute('aria-label', dynamic ? buttonState.label : (defaults?.ariaLabel ?? buttonState.label))
        if (action === 'paste') {
          button.classList.toggle(
            'graph-selection-bar__paste--cut',
            state.hasClipboard && state.clipboardKind === 'cut',
          )
          button.classList.toggle(
            'graph-selection-bar__paste--ready',
            state.hasClipboard && state.clipboardKind === 'copy',
          )
        }
        continue
      }

      if (action === 'add') {
        const pressed = Boolean(buttonState.pressed)
        button.classList.toggle('active', pressed)
        button.setAttribute('aria-pressed', String(pressed))
        if (pressed) {
          button.title = buttonState.label
          button.setAttribute('aria-label', buttonState.label)
        } else {
          button.title = defaults?.title ?? buttonState.label
          button.setAttribute('aria-label', defaults?.ariaLabel ?? buttonState.label)
        }
        continue
      }

      if (defaults?.title === null) {
        button.title = buttonState.label
      }
      if (defaults?.ariaLabel === null) {
        button.setAttribute('aria-label', buttonState.label)
      }
    }
  }

  dispose(): void {
    if (this.disposed) {
      return
    }
    this.disposed = true
    this.listeners?.abort()
    this.listeners = undefined
  }
}
