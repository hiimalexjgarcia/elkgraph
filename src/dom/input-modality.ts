import { isEditablePath } from './interaction'

export type InputMode = 'pointer' | 'touch'

export interface InputModalityState {
  mode: InputMode
  hasKeyboard: boolean
}

export type InputModalityListener = (state: Readonly<InputModalityState>) => void

function queryMatches(query: string): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return window.matchMedia(query).matches
}

function readInitialModalityState(): InputModalityState {
  const coarsePrimary = queryMatches('(pointer: coarse)')
  const noHover = queryMatches('(hover: none)')
  const canHover = queryMatches('(hover: hover)')
  const anyFine = queryMatches('(any-pointer: fine)')

  return {
    mode: (coarsePrimary || noHover) && !canHover ? 'touch' : 'pointer',
    hasKeyboard: canHover || anyFine,
  }
}

/**
 * Tracks the active input modality (`touch` vs. `pointer`) and whether a
 * hardware keyboard appears available.
 *
 * Seeds from media queries, then reacts live to `pointerdown`, non-editable
 * `keydown`, and media-query `change` events so hybrid devices (touch laptops,
 * tablets with trackpad/keyboard) switch seamlessly without page reloads.
 */
export class InputModalityTracker {
  private readonly listeners = new Set<InputModalityListener>()
  private readonly root?: HTMLElement
  private state: InputModalityState
  private abortController?: AbortController
  private mounted = false
  private disposed = false

  constructor(root?: HTMLElement) {
    this.root = root
    this.state = readInitialModalityState()
  }

  get mode(): InputMode {
    return this.state.mode
  }

  get isTouch(): boolean {
    return this.state.mode === 'touch'
  }

  get hasKeyboard(): boolean {
    return this.state.hasKeyboard
  }

  get current(): Readonly<InputModalityState> {
    return { ...this.state }
  }

  mount(): void {
    if (this.disposed) {
      throw new Error('Cannot mount a disposed input modality tracker')
    }
    if (this.mounted) {
      return
    }
    this.mounted = true
    this.syncRootAttributes()

    const controller = new AbortController()
    this.abortController = controller
    const { signal } = controller

    if (typeof document !== 'undefined') {
      document.addEventListener('pointerdown', (event) => {
        if (event.pointerType === 'touch') {
          this.updateState({ mode: 'touch' })
        } else if (event.pointerType === 'mouse' || event.pointerType === 'pen') {
          this.updateState({ mode: 'pointer' })
        }
      }, { capture: true, signal })

      // Ignore editable inputs so typing with a mobile soft keyboard does not
      // falsely flag hardware keyboard availability.
      document.addEventListener('keydown', (event) => {
        if (isEditablePath(event.composedPath())) {
          return
        }
        this.updateState({ hasKeyboard: true })
      }, { capture: true, signal })
    }

    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      const handleMediaChange = (): void => {
        this.updateState(readInitialModalityState())
      }
      for (const query of ['(pointer: coarse)', '(hover: hover)']) {
        const mql = window.matchMedia(query)
        mql.addEventListener?.('change', handleMediaChange, { signal })
      }
    }
  }

  subscribe(listener: InputModalityListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  dispose(): void {
    if (this.disposed) {
      return
    }
    this.disposed = true
    this.abortController?.abort()
    this.abortController = undefined
    this.listeners.clear()
  }

  private updateState(patch: Partial<InputModalityState>): void {
    const nextMode = patch.mode ?? this.state.mode
    const nextHasKeyboard = patch.hasKeyboard ?? this.state.hasKeyboard
    if (nextMode === this.state.mode && nextHasKeyboard === this.state.hasKeyboard) {
      return
    }
    this.state = { mode: nextMode, hasKeyboard: nextHasKeyboard }
    this.syncRootAttributes()
    const snapshot = this.current
    for (const listener of this.listeners) {
      listener(snapshot)
    }
  }

  private syncRootAttributes(): void {
    if (!this.root) {
      return
    }
    this.root.dataset.inputMode = this.state.mode
    this.root.dataset.hasKeyboard = String(this.state.hasKeyboard)
  }
}
