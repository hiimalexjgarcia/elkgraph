import type { Graph, GraphPosition, Point } from '../graph/graph'
import { endpointFromPath, isInteractivePath, nodeFromPath, type GraphNodeElement } from '../dom/interaction'

/** Pointer travel (in CSS pixels) before a press turns into a drag. */
const dragStartThresholdPx = 3

/**
 * Canvas-space position of a node dragged from `startClient` to
 * `currentClient` at the given zoom.
 *
 * Nodes live inside a scaled canvas, so a client-space delta must be divided
 * by the zoom to become a canvas-space delta.
 */
export function computeDragPosition(
  start: Point,
  startClient: Point,
  currentClient: Point,
  zoom: number,
): Point {
  const scale = zoom || 1
  return {
    x: start.x + (currentClient.x - startClient.x) / scale,
    y: start.y + (currentClient.y - startClient.y) / scale,
  }
}

/** True once the pointer has travelled far enough to count as a drag. */
export function hasDragged(
  startClient: Point,
  currentClient: Point,
  threshold = dragStartThresholdPx,
): boolean {
  return Math.hypot(
    currentClient.x - startClient.x,
    currentClient.y - startClient.y,
  ) > threshold
}

interface NodeDrag {
  node: GraphNodeElement
  pointerId: number
  startClient: Point
  startPosition: Point
  moved: boolean
}

export interface NodeDragCallbacks {
  /** Current viewport zoom, used to convert client deltas to canvas deltas. */
  getZoom: () => number
  /** Persist the final node position into the graph model. */
  onCommit: (id: string, position: GraphPosition) => void
  /** Swallow the click synthesized after a drag so it is not treated as a tap. */
  suppressClick: () => void
}

/**
 * Pointer-driven node dragging.
 *
 * Only isolated nodes (those with no edges) are draggable; connected nodes are
 * positioned by the layout engine and stay locked. Dragging updates the node's
 * CSS position live and commits the final position to the graph on release.
 */
export class GraphNodeDragController {
  private drag?: NodeDrag
  private mounted = false
  private disposed = false

  constructor(
    private readonly container: HTMLDivElement,
    private readonly graph: Graph,
    private readonly callbacks: NodeDragCallbacks,
  ) {}

  mount(): void {
    if (this.disposed) {
      throw new Error('Cannot mount a disposed graph node drag controller')
    }
    if (this.mounted) {
      return
    }
    this.mounted = true
    this.container.addEventListener('pointerdown', this.pointerDown)
    this.container.addEventListener('pointermove', this.pointerMove)
    this.container.addEventListener('pointerup', this.pointerEnd)
    this.container.addEventListener('pointercancel', this.pointerEnd)
    this.container.addEventListener('lostpointercapture', this.lostCapture)
  }

  dispose(): void {
    if (this.disposed) {
      return
    }
    this.disposed = true
    this.container.removeEventListener('pointerdown', this.pointerDown)
    this.container.removeEventListener('pointermove', this.pointerMove)
    this.container.removeEventListener('pointerup', this.pointerEnd)
    this.container.removeEventListener('pointercancel', this.pointerEnd)
    this.container.removeEventListener('lostpointercapture', this.lostCapture)
    this.clearDrag()
  }

  private readonly pointerDown = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return
    }
    if (this.drag || isInteractivePath(event.composedPath())) {
      return
    }
    // Presses on a connection handle belong to the connection controller, not
    // node dragging.
    if (endpointFromPath(event.composedPath())) {
      return
    }

    const node = nodeFromPath(event.composedPath())
    if (!node || this.isLocked(node)) {
      return
    }

    this.drag = {
      node,
      pointerId: event.pointerId,
      startClient: { x: event.clientX, y: event.clientY },
      startPosition: { x: node.offsetLeft, y: node.offsetTop },
      moved: false,
    }
    node.setPointerCapture(event.pointerId)
  }

  private readonly pointerMove = (event: PointerEvent): void => {
    const drag = this.drag
    if (!drag || event.pointerId !== drag.pointerId) {
      return
    }

    const currentClient = { x: event.clientX, y: event.clientY }
    if (!drag.moved) {
      if (!hasDragged(drag.startClient, currentClient)) {
        return
      }
      drag.moved = true
      drag.node.classList.add('graph-node-dragging')
    }

    const position = computeDragPosition(
      drag.startPosition,
      drag.startClient,
      currentClient,
      this.callbacks.getZoom(),
    )
    drag.node.style.left = `${position.x}px`
    drag.node.style.top = `${position.y}px`
  }

  private readonly pointerEnd = (event: PointerEvent): void => {
    const drag = this.drag
    if (drag && event.pointerId === drag.pointerId) {
      this.finishDrag(drag)
    }
  }

  private readonly lostCapture = (event: PointerEvent): void => {
    const drag = this.drag
    if (drag && event.pointerId === drag.pointerId) {
      this.finishDrag(drag)
    }
  }

  private finishDrag(drag: NodeDrag): void {
    this.drag = undefined
    if (drag.node.hasPointerCapture(drag.pointerId)) {
      drag.node.releasePointerCapture(drag.pointerId)
    }
    drag.node.classList.remove('graph-node-dragging')
    if (!drag.moved) {
      return
    }

    this.callbacks.onCommit(drag.node.id, {
      x: drag.node.offsetLeft,
      y: drag.node.offsetTop,
    })
    this.callbacks.suppressClick()
  }

  private clearDrag(): void {
    const drag = this.drag
    this.drag = undefined
    if (!drag) {
      return
    }
    if (drag.node.hasPointerCapture(drag.pointerId)) {
      drag.node.releasePointerCapture(drag.pointerId)
    }
    drag.node.classList.remove('graph-node-dragging')
  }

  private isLocked(node: GraphNodeElement): boolean {
    return this.graph.getConnectedNodeIds().has(node.id)
  }
}