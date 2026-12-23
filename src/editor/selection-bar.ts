export type SelectionBarAction =
  | 'edit'
  | 'connect'
  | 'details'
  | 'insert'
  | 'copy'
  | 'cut'
  | 'duplicate'
  | 'paste'
  | 'clear-clipboard'
  | 'delete'

export interface SelectionBarState {
  selectionType?: 'node' | 'edge'
  selectedNodeCount?: number
  isConnectMode?: boolean
  canInspectDetails?: boolean
  hasClipboard: boolean
  clipboardKind?: 'copy' | 'cut'
  clipboardSummary?: string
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
  'edit',
  'connect',
  'details',
  'insert',
  'copy',
  'cut',
  'duplicate',
  'paste',
  'clear-clipboard',
  'delete',
])

function isSelectionBarAction(value: string | undefined): value is SelectionBarAction {
  return value !== undefined && knownActions.has(value as SelectionBarAction)
}

/**
 * Pure state-to-view-model mapping for the universal contextual selection bar.
 *
 * Shows whenever a node/edge is selected or the clipboard holds a fragment,
 * and hides while inline label editing is active so it never competes with
 * keyboard input or mobile soft keyboards.
 */
export function computeSelectionBarState(state: SelectionBarState): SelectionBarViewModel {
  const hasNode = state.selectionType === 'node'
  const hasEdge = state.selectionType === 'edge'
  const isMultiNode = hasNode && (state.selectedNodeCount ?? 1) > 1
  const isSingleNode = hasNode && !isMultiNode
  const pasteLabel = hasEdge
    ? state.clipboardSummary ? `Paste ${state.clipboardSummary} on edge` : 'Paste on edge'
    : state.clipboardSummary ? `Paste ${state.clipboardSummary}` : 'Paste'
  const deleteLabel = hasEdge
    ? 'Delete edge'
    : isMultiNode ? `Delete ${state.selectedNodeCount} items` : 'Delete'
  const visible = !state.editingLabel && (
    state.selectionType !== undefined
    || state.hasClipboard
  )

  return {
    visible,
    buttons: {
      edit: {
        visible: isSingleNode,
        disabled: false,
        label: 'Edit label',
      },
      connect: {
        visible: isSingleNode,
        disabled: false,
        pressed: Boolean(state.isConnectMode),
        label: state.isConnectMode ? 'Cancel connect' : 'Connect',
      },
      details: {
        visible: isSingleNode && Boolean(state.canInspectDetails),
        disabled: false,
        label: 'Details',
      },
      insert: {
        visible: hasEdge,
        disabled: false,
        label: 'Insert node',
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
      duplicate: {
        visible: hasNode,
        disabled: false,
        label: 'Duplicate',
      },
      paste: {
        visible: state.hasClipboard,
        disabled: !state.hasClipboard,
        label: pasteLabel,
      },
      'clear-clipboard': {
        visible: state.selectionType === undefined && state.hasClipboard,
        disabled: false,
        label: 'Clear clipboard',
      },
      delete: {
        visible: hasNode || hasEdge,
        disabled: false,
        label: deleteLabel,
      },
    },
  }
}

interface ButtonDefaults {
  title: string | null
  ariaLabel: string | null
}

/**
 * Universal contextual selection and clipboard action bar controller.
 *
 * Binds `[data-selection-action]` buttons inside a consumer-supplied toolbar
 * element and renders as a floating bottom-center pill on wide containers or
 * a docked footer below the viewport on narrow/short-landscape layouts.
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
      if (wasFocused && (button.hidden || button.disabled) && !this.element.hidden) {
        const fallback = Array.from(this.buttons.values()).find(
          (candidate) => !candidate.hidden && !candidate.disabled,
        )
        fallback?.focus()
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

      if (action === 'connect') {
        const pressed = Boolean(buttonState.pressed)
        button.classList.toggle('btn-primary', pressed)
        button.classList.toggle('btn-outline-primary', !pressed)
        button.classList.toggle('active', pressed)
        button.setAttribute('aria-pressed', String(pressed))
        button.title = pressed ? buttonState.label : (defaults?.title ?? buttonState.label)
        button.setAttribute('aria-label', pressed ? buttonState.label : (defaults?.ariaLabel ?? buttonState.label))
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
