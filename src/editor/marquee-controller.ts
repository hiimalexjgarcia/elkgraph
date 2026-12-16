import type { Point } from '../graph/graph'
import { isGraphElementAtPoint, isInteractivePath, isViewportOverlayPath } from '../dom/interaction'

export interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

const marqueeThresholdPx = 4

export function normalizeRect(start: Point, end: Point): Rect {
  return {
    left: Math.min(start.x, end.x),
    top: Math.min(start.y, end.y),
    right: Math.max(start.x, end.x),
    bottom: Math.max(start.y, end.y),
  }
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top
}

export function findIdsIntersectingRect(
  items: ReadonlyArray<{ id: string; rect: Rect }>,
  selectionRect: Rect,
): string[] {
  return items
    .filter((item) => rectsIntersect(item.rect, selectionRect))
    .map((item) => item.id)
}

export interface GraphMarqueeSelectionOptions {
  viewport: HTMLDivElement
  container: HTMLDivElement
  getSelectedNodeIds: () => readonly string[]
  onSelectNodes: (ids: readonly string[]) => void
  suppressClick: () => void
}

interface MarqueeDrag {
  pointerId: number
  startClient: Point
  initialNodeIds: string[]
  moved: boolean
}

/**
 * Shift+drag rectangular marquee selection over empty canvas space.
 */
export class GraphMarqueeSelectionController {
  private drag?: MarqueeDrag
  private box?: HTMLDivElement
  private mounted = false
  private disposed = false

  private readonly pointerDownListener = (event: PointerEvent): void => this.handlePointerDown(event)
  private readonly pointerMoveListener = (event: PointerEvent): void => this.handlePointerMove(event)
  private readonly pointerEndListener = (event: PointerEvent): void => this.handlePointerEnd(event)

  constructor(private readonly options: GraphMarqueeSelectionOptions) {}

  mount(): void {
    if (this.disposed) {
      throw new Error('Cannot mount a disposed graph marquee selection controller')
    }
    if (this.mounted) {
      return
    }
    this.mounted = true
    const { viewport } = this.options
    viewport.addEventListener('pointerdown', this.pointerDownListener)
    viewport.addEventListener('pointermove', this.pointerMoveListener)
    viewport.addEventListener('pointerup', this.pointerEndListener)
    viewport.addEventListener('pointercancel', this.pointerEndListener)
    viewport.addEventListener('lostpointercapture', this.pointerEndListener)
  }

  dispose(): void {
    if (this.disposed) {
      return
    }
    this.disposed = true
    const { viewport } = this.options
    viewport.removeEventListener('pointerdown', this.pointerDownListener)
    viewport.removeEventListener('pointermove', this.pointerMoveListener)
    viewport.removeEventListener('pointerup', this.pointerEndListener)
    viewport.removeEventListener('pointercancel', this.pointerEndListener)
    viewport.removeEventListener('lostpointercapture', this.pointerEndListener)
    this.clearDrag()
    this.box?.remove()
    this.box = undefined
  }

  private handlePointerDown(event: PointerEvent): void {
    const path = event.composedPath()
    if (
      this.drag
      || event.button !== 0
      || !event.shiftKey
      || event.pointerType === 'touch'
      || isInteractivePath(path)
      || isViewportOverlayPath(path)
      || isGraphElementAtPoint(event.clientX, event.clientY)
    ) {
      return
    }

    this.drag = {
      pointerId: event.pointerId,
      startClient: { x: event.clientX, y: event.clientY },
      initialNodeIds: [...this.options.getSelectedNodeIds()],
      moved: false,
    }
  }

  private handlePointerMove(event: PointerEvent): void {
    const drag = this.drag
    if (!drag || event.pointerId !== drag.pointerId) {
      return
    }

    const currentClient = { x: event.clientX, y: event.clientY }
    if (!drag.moved) {
      if (Math.hypot(currentClient.x - drag.startClient.x, currentClient.y - drag.startClient.y) <= marqueeThresholdPx) {
        return
      }
      drag.moved = true
      if (!this.options.viewport.hasPointerCapture(drag.pointerId)) {
        this.options.viewport.setPointerCapture(drag.pointerId)
      }
    }

    const rect = normalizeRect(drag.startClient, currentClient)
    this.updateBox(rect)

    const items = Array.from(this.options.container.querySelectorAll<HTMLElement>('graph-node'))
      .map((node) => {
        const bounds = node.getBoundingClientRect()
        return {
          id: node.id,
          rect: {
            left: bounds.left,
            top: bounds.top,
            right: bounds.right,
            bottom: bounds.bottom,
          },
        }
      })
    const hitIds = findIdsIntersectingRect(items, rect)
    this.options.onSelectNodes([...drag.initialNodeIds, ...hitIds])
  }

  private handlePointerEnd(event: PointerEvent): void {
    const drag = this.drag
    if (!drag || event.pointerId !== drag.pointerId) {
      return
    }

    const moved = drag.moved
    this.clearDrag()
    if (moved) {
      this.options.suppressClick()
    }
  }

  private updateBox(rect: Rect): void {
    const { viewport } = this.options
    if (!this.box) {
      this.box = document.createElement('div')
      this.box.className = 'graph-marquee-box'
      this.box.setAttribute('aria-hidden', 'true')
      viewport.appendChild(this.box)
    }

    const bounds = viewport.getBoundingClientRect()
    this.box.hidden = false
    this.box.style.left = `${rect.left - bounds.left - viewport.clientLeft}px`
    this.box.style.top = `${rect.top - bounds.top - viewport.clientTop}px`
    this.box.style.width = `${rect.right - rect.left}px`
    this.box.style.height = `${rect.bottom - rect.top}px`
  }

  private clearDrag(): void {
    const drag = this.drag
    this.drag = undefined
    if (this.box) {
      this.box.hidden = true
    }
    if (drag && this.options.viewport.hasPointerCapture(drag.pointerId)) {
      this.options.viewport.releasePointerCapture(drag.pointerId)
    }
  }
}
