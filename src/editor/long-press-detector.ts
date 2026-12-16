import { isInteractivePath, isViewportOverlayPath } from '../dom/interaction'

interface LongPressCallbacks {
  /** Fired after the press is held without moving. */
  onLongPress: (path: EventTarget[], x: number, y: number) => void
  /** Fired for a quick touch tap that was not consumed by a long-press. */
  onTap: (event: PointerEvent) => void
}

/**
 * Detects a touch long-press (and plain taps) on the graph viewport.
 *
 * Touch input uses `touch-action: none`, which suppresses synthesized click
 * events, so taps are reported from pointerup here instead.
 */
export class LongPressDetector {
  private timer?: number
  private start?: { x: number; y: number }
  private path: EventTarget[] = []
  private pointerId?: number
  private handled = false
  private moved = false

  constructor(
    private readonly callbacks: LongPressCallbacks,
    private readonly delayMs = 500,
    private readonly moveThresholdPx = 10,
  ) {}

  /** True while the most recent touch sequence opened a context menu. */
  get didHandleLongPress(): boolean {
    return this.handled
  }

  readonly pointerDown = (event: PointerEvent): void => {
    if (event.pointerType !== 'touch') {
      return
    }
    window.clearTimeout(this.timer)
    // A second touch means a pinch/zoom gesture, not a long-press.
    if (this.start) {
      this.cancel()
      return
    }
    this.handled = false
    this.moved = false
    this.path = event.composedPath()
    if (isInteractivePath(this.path) || isViewportOverlayPath(this.path)) {
      return
    }
    this.pointerId = event.pointerId
    this.start = { x: event.clientX, y: event.clientY }
    this.timer = window.setTimeout(() => {
      this.timer = undefined
      if (!this.start || isInteractivePath(this.path) || isViewportOverlayPath(this.path)) {
        return
      }
      this.handled = true
      this.callbacks.onLongPress(this.path, this.start.x, this.start.y)
    }, this.delayMs)
  }

  readonly pointerMove = (event: PointerEvent): void => {
    if (this.timer === undefined || !this.start) {
      return
    }
    if (event.pointerId !== this.pointerId) {
      this.cancel()
      return
    }
    const moved = Math.hypot(
      event.clientX - this.start.x,
      event.clientY - this.start.y,
    ) > this.moveThresholdPx
    if (moved) {
      this.moved = true
      this.cancel()
    }
  }

  readonly pointerUp = (event: PointerEvent): void => {
    if (event.pointerId !== this.pointerId) {
      return
    }
    const handled = this.handled
    const moved = this.moved
    const start = this.start
    this.cancel()
    if (event.pointerType === 'touch' && !handled && !moved && start) {
      this.callbacks.onTap(event)
    }
  }

  readonly pointerCancel = (event: PointerEvent): void => {
    if (event.pointerId === this.pointerId) {
      this.cancel()
    }
  }

  cancel(): void {
    window.clearTimeout(this.timer)
    this.timer = undefined
    this.start = undefined
    this.pointerId = undefined
  }

  dispose(): void {
    this.cancel()
  }
}