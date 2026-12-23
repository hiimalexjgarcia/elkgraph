import type { Graph, GraphNode, GraphPosition, Point } from '../graph/graph'
import type { GraphHistory } from '../graph/graph-history'
import { nodePositionFromCenter } from '../graph/node-geometry'
import {
  endpointFromPath,
  isEditablePath,
  isGraphElementAtPoint,
  nodeAtPoint,
  nodeFromPath,
  type GraphNodeElement,
} from '../dom/interaction'

/** Pointer travel (in CSS pixels) before a press turns into a connection drag. */
const dragStartThresholdPx = 3

/** Canvas-space centre of a node element. */
export function nodeCenter(node: GraphNodeElement): Point {
  return {
    x: node.offsetLeft + node.offsetWidth / 2,
    y: node.offsetTop + node.offsetHeight / 2,
  }
}

/** Canvas-space perimeter point matching the outgoing connection handle. */
export function endpointAnchor(node: GraphNodeElement, direction?: string): Point {
  switch (direction) {
    case 'RIGHT':
      return { x: node.offsetLeft + node.offsetWidth, y: node.offsetTop + node.offsetHeight / 2 }
    case 'UP':
      return { x: node.offsetLeft + node.offsetWidth / 2, y: node.offsetTop }
    case 'LEFT':
      return { x: node.offsetLeft, y: node.offsetTop + node.offsetHeight / 2 }
    default:
      return { x: node.offsetLeft + node.offsetWidth / 2, y: node.offsetTop + node.offsetHeight }
  }
}

export type ConnectionDropKind = 'connect' | 'self' | 'duplicate' | 'cycle'

const connectionDropMessages: Record<Exclude<ConnectionDropKind, 'connect'>, string> = {
  self: 'Choose a different target node.',
  duplicate: 'Those nodes are already connected.',
  cycle: 'That connection would create a cycle.',
}

/** Classify a potential source→target connection against the graph rules. */
export function classifyConnectionDrop(
  graph: Graph,
  sourceId: string,
  targetId: string,
): ConnectionDropKind {
  if (sourceId === targetId) {
    return 'self'
  }
  if (graph.wouldCreateDuplicate(sourceId, targetId)) {
    return 'duplicate'
  }
  if (graph.wouldCreateCycle(sourceId, targetId)) {
    return 'cycle'
  }
  return 'connect'
}

export type ConnectionResult = { ok: true } | { ok: false; message: string }

/** Add an edge if the graph rules allow it, otherwise return a user-facing reason. */
export function connectNodes(graph: Graph, sourceId: string, targetId: string): ConnectionResult {
  const kind = classifyConnectionDrop(graph, sourceId, targetId)
  if (kind !== 'connect') {
    return { ok: false, message: connectionDropMessages[kind] }
  }

  try {
    graph.addEdge(sourceId, targetId)
    return { ok: true }
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : 'Could not connect those nodes.',
    }
  }
}

interface ConnectionDrag {
  sourceId: string
  source: GraphNodeElement
  pointerId: number
  startClient: Point
  moved: boolean
}

export interface ConnectionCallbacks {
  graph: Graph
  container: HTMLDivElement
  /** Convert a client point to canvas coordinates (undefined when outside). */
  canvasPointFromClient: (clientX: number, clientY: number) => GraphPosition | undefined
  /** Create a node connected to `sourceId` at the given canvas position. */
  addConnectedNode: (sourceId: string, position: GraphPosition) => Promise<GraphNode>
  /** Persist and re-render the graph after an edge is added. */
  render: () => void
  onStatus: (message: string) => void
  onSelectNode: (nodeId: string) => void
  /** Swallow the click synthesized after a connection drag. */
  suppressClick: () => void
  /** Records drag-created edges; connected-node creation is recorded by the canvas. */
  history?: GraphHistory
}

/**
 * Pointer-driven connection creation.
 *
 * Pressing a node's endpoint dot and dragging draws a live preview line. On
 * release over another node the edge is created (subject to the graph's
 * cycle/duplicate rules); release over empty canvas creates a new node wired to
 * the source; release anywhere else cancels.
 */
export class GraphConnectionController {
  private drag?: ConnectionDrag
  private previewSvg?: SVGSVGElement
  private previewLine?: SVGLineElement
  private mounted = false
  private disposed = false

  constructor(private readonly callbacks: ConnectionCallbacks) {}

  mount(): void {
    if (this.disposed) {
      throw new Error('Cannot mount a disposed graph connection controller')
    }
    if (this.mounted) {
      return
    }
    this.mounted = true
    const container = this.callbacks.container
    container.addEventListener('pointerdown', this.pointerDown)
    container.addEventListener('pointermove', this.pointerMove)
    container.addEventListener('pointerup', this.pointerEnd)
    container.addEventListener('pointercancel', this.pointerCancel)
    container.addEventListener('lostpointercapture', this.lostCapture)
  }

  dispose(): void {
    if (this.disposed) {
      return
    }
    this.disposed = true
    const container = this.callbacks.container
    container.removeEventListener('pointerdown', this.pointerDown)
    container.removeEventListener('pointermove', this.pointerMove)
    container.removeEventListener('pointerup', this.pointerEnd)
    container.removeEventListener('pointercancel', this.pointerCancel)
    container.removeEventListener('lostpointercapture', this.lostCapture)
    this.clearDrag()
    this.previewSvg?.remove()
    this.previewSvg = undefined
    this.previewLine = undefined
  }

  private readonly pointerDown = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') {
      return
    }
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return
    }
    if (this.drag || isEditablePath(event.composedPath())) {
      return
    }

    const path = event.composedPath()
    if (!endpointFromPath(path)) {
      return
    }

    const node = nodeFromPath(path)
    if (!node) {
      return
    }

    this.drag = {
      sourceId: node.id,
      source: node,
      pointerId: event.pointerId,
      startClient: { x: event.clientX, y: event.clientY },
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
      if (Math.hypot(
        currentClient.x - drag.startClient.x,
        currentClient.y - drag.startClient.y,
      ) <= dragStartThresholdPx) {
        return
      }
      event.preventDefault()
      drag.moved = true
      drag.source.classList.add('graph-node-connecting')
    }

    this.updatePreview(drag, currentClient)
  }

  private readonly pointerEnd = (event: PointerEvent): void => {
    const drag = this.drag
    if (drag && event.pointerId === drag.pointerId) {
      this.finishDrag(drag, { x: event.clientX, y: event.clientY })
    }
  }

  private readonly pointerCancel = (event: PointerEvent): void => {
    const drag = this.drag
    if (drag && event.pointerId === drag.pointerId) {
      this.clearDrag()
    }
  }

  private readonly lostCapture = (event: PointerEvent): void => {
    const drag = this.drag
    if (drag && event.pointerId === drag.pointerId) {
      this.clearDrag()
    }
  }

  private finishDrag(drag: ConnectionDrag, client: Point): void {
    this.drag = undefined
    this.clearPreview()
    if (drag.source.hasPointerCapture(drag.pointerId)) {
      drag.source.releasePointerCapture(drag.pointerId)
    }
    drag.source.classList.remove('graph-node-connecting')

    if (!drag.moved) {
      return
    }

    this.callbacks.suppressClick()
    const target = nodeAtPoint(this.callbacks.container, client.x, client.y)
    if (target) {
      this.connectToNode(drag.sourceId, target.id)
      return
    }

    this.createNodeAt(drag.sourceId, client)
  }

  private connectToNode(sourceId: string, targetId: string): void {
    const before = this.callbacks.history?.capture()
    const result = connectNodes(this.callbacks.graph, sourceId, targetId)
    if (!result.ok) {
      this.callbacks.onStatus(result.message)
      return
    }

    if (before) {
      this.callbacks.history?.commit('Connect nodes', 'Edge removed.', before)
    }
    this.callbacks.onSelectNode(targetId)
    this.callbacks.onStatus('Connected.')
    this.callbacks.render()
  }

  private createNodeAt(sourceId: string, client: Point): void {
    if (isGraphElementAtPoint(client.x, client.y)) {
      return
    }
    const point = this.callbacks.canvasPointFromClient(client.x, client.y)
    if (!point) {
      return
    }

    this.callbacks.onStatus('Creating connected node...')
    this.callbacks.addConnectedNode(sourceId, nodePositionFromCenter(point)).then((node) => {
      this.callbacks.onSelectNode(node.id)
      this.callbacks.onStatus('Connected.')
    }).catch((error: unknown) => {
      console.error(error)
      this.callbacks.onStatus('Could not create the connected node.')
    })
  }

  private updatePreview(drag: ConnectionDrag, client: Point): void {
    const line = this.ensurePreview()
    const start = endpointAnchor(drag.source, this.callbacks.container.dataset.layoutDirection)
    const end = this.callbacks.canvasPointFromClient(client.x, client.y)
    if (!line || !end) {
      return
    }
    line.setAttribute('x1', `${start.x}`)
    line.setAttribute('y1', `${start.y}`)
    line.setAttribute('x2', `${end.x}`)
    line.setAttribute('y2', `${end.y}`)
  }

  private ensurePreview(): SVGLineElement | undefined {
    if (this.previewLine) {
      return this.previewLine
    }
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('class', 'graph-connection-preview')
    svg.setAttribute('aria-hidden', 'true')
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line')
    line.setAttribute('class', 'graph-connection-preview-line')
    svg.appendChild(line)
    this.callbacks.container.appendChild(svg)
    this.previewSvg = svg
    this.previewLine = line
    return line
  }

  private clearPreview(): void {
    this.previewLine?.removeAttribute('x1')
    this.previewLine?.removeAttribute('y1')
    this.previewLine?.removeAttribute('x2')
    this.previewLine?.removeAttribute('y2')
  }

  private clearDrag(): void {
    const drag = this.drag
    this.drag = undefined
    this.clearPreview()
    if (!drag) {
      return
    }
    if (drag.source.hasPointerCapture(drag.pointerId)) {
      drag.source.releasePointerCapture(drag.pointerId)
    }
    drag.source.classList.remove('graph-node-connecting')
  }
}