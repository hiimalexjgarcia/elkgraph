import type { Graph, GraphNode, GraphPosition } from '../graph/graph'
import type { GraphHistory } from '../graph/graph-history'
import { findFreeFragmentPosition, graphNodeHeight, graphNodeWidth } from '../graph/node-geometry'
import type { GraphCanvas } from '../canvas/graph-canvas'
import {
  createFragment,
  pasteFragment,
  pasteFragmentAfterNode,
  pasteFragmentOnEdge,
  type ClipboardFragmentKind,
  type GraphClipboard,
  type GraphFragment,
  type PasteOptions,
} from './clipboard'
import type { ResolvedEditorLabels } from './editor-labels'

export interface GraphClipboardActionsOptions {
  graph: Graph
  canvas: GraphCanvas
  history: GraphHistory
  clipboard: GraphClipboard
  labels: ResolvedEditorLabels
  transformPastedNode?: (node: GraphNode, kind: ClipboardFragmentKind) => void
  getSelectedEdgeId: () => string | undefined
  onSelectNodes: (nodeIds: readonly string[]) => void
  onClearSelection: () => void
  onNodesRemoved: (nodeIds: readonly string[]) => void
  onStatus: (message: string, options?: { transient?: boolean }) => void
}

interface PasteTargetOptions {
  edgeId?: string
  afterNodeId?: string
  position?: GraphPosition
  offsetStep?: number
}

/**
 * Orchestrates copy, cut, duplicate, and context-aware paste actions against
 * the graph, history, clipboard, and canvas.
 */
export class GraphClipboardActions {
  constructor(private readonly options: GraphClipboardActionsOptions) {}

  copyNodes(nodeIds: readonly string[]): void {
    const nodes = this.resolveNodes(nodeIds)
    if (nodes.length === 0) {
      this.options.onStatus(`Select a ${this.options.labels.item} to copy.`)
      return
    }

    const fragment = createFragment(this.options.graph, nodes.map((node) => node.id), 'copy')
    if (!fragment) {
      this.options.onStatus('Nothing to copy.')
      return
    }

    this.options.clipboard.write(fragment)
    this.options.onStatus(nodes.length === 1
      ? `Copied "${nodes[0].label}".`
      : `Copied ${nodes.length} ${this.options.labels.items}.`, { transient: true })
  }

  cutNodes(nodeIds: readonly string[]): boolean {
    const nodes = this.resolveNodes(nodeIds)
    if (nodes.length === 0) {
      this.options.onStatus(`Select a ${this.options.labels.item} to cut.`)
      return false
    }

    const ids = nodes.map((node) => node.id)
    const fragment = createFragment(this.options.graph, ids, 'cut')
    if (!fragment) {
      this.options.onStatus('Nothing to cut.')
      return false
    }

    const existingEdgeKeys = new Set(
      this.options.graph.edges.map((edge) => `${edge.sourceNodeId}->${edge.targetNodeId}`),
    )
    const { item, items, itemCapitalized } = this.options.labels
    const label = nodes.length === 1 ? `Cut ${item}` : `Cut ${nodes.length} ${items}`
    const message = nodes.length === 1
      ? `${itemCapitalized} "${nodes[0].label}" restored.`
      : `${nodes.length} ${items} restored.`
    this.options.history.record(label, message, () => {
      for (const id of ids) {
        if (this.options.graph.getNode(id)) {
          this.options.graph.removeNode(id)
        }
      }
    }, { cut: true })

    const bridgeEdges = this.options.graph.edges
      .filter((edge) => !existingEdgeKeys.has(`${edge.sourceNodeId}->${edge.targetNodeId}`))
      .map(({ sourceNodeId, targetNodeId }) => ({ sourceNodeId, targetNodeId }))
    if (bridgeEdges.length > 0) {
      fragment.bridgeEdges = bridgeEdges
    }
    this.options.clipboard.write(fragment)

    this.options.onNodesRemoved(ids)
    this.options.onClearSelection()
    this.options.onStatus(nodes.length === 1
      ? `Cut "${nodes[0].label}".`
      : `Cut ${nodes.length} ${items}.`, { transient: true })
    this.options.canvas.render().catch(console.error)
    return true
  }

  duplicateNodes(nodeIds: readonly string[]): void {
    const nodes = this.resolveNodes(nodeIds)
    if (nodes.length === 0) {
      this.options.onStatus(`Select a ${this.options.labels.item} to duplicate.`)
      return
    }

    const fragment = createFragment(this.options.graph, nodes.map((node) => node.id), 'copy')
    if (!fragment) {
      this.options.onStatus('Nothing to duplicate.')
      return
    }

    const { item, items } = this.options.labels
    const label = nodes.length === 1 ? `Duplicate ${item}` : `Duplicate ${nodes.length} ${items}`
    const message = nodes.length === 1 ? `Duplicated ${item} removed.` : `Duplicated ${items} removed.`
    void this.insertFragment(fragment, label, message)
  }

  /**
   * Paste the in-memory clipboard. When an edge is selected (unless `standalone`
   * is true), the fragment is spliced between the edge's endpoints.
   */
  async paste(options: { standalone?: boolean; position?: GraphPosition } = {}): Promise<void> {
    const selectedEdgeId = this.options.getSelectedEdgeId()
    if (!options.standalone && selectedEdgeId) {
      await this.pasteOnEdge(selectedEdgeId)
      return
    }

    await this.pasteFromClipboard({ position: options.position })
  }

  /** Paste the in-memory clipboard onto a specific edge, splitting it. */
  async pasteOnEdge(edgeId: string): Promise<void> {
    if (!this.options.graph.edges.some((edge) => edge.id === edgeId)) {
      return
    }

    await this.pasteFromClipboard({ edgeId })
  }

  /** Paste the in-memory clipboard downstream of a specific node. */
  async pasteAfterNode(nodeId: string): Promise<void> {
    if (!this.options.graph.getNode(nodeId)) {
      return
    }

    await this.pasteFromClipboard({ afterNodeId: nodeId })
  }

  private resolveNodes(nodeIds: readonly string[]): GraphNode[] {
    return Array.from(new Set(nodeIds))
      .map((id) => this.options.graph.getNode(id))
      .filter((node): node is GraphNode => node !== undefined)
  }

  private async pasteFromClipboard(target: PasteTargetOptions = {}): Promise<void> {
    const fragment = this.options.clipboard.read()
    if (!fragment) {
      this.options.onStatus('Nothing to paste.')
      return
    }

    const { item, items } = this.options.labels
    const noun = fragment.nodes.length === 1 ? item : items
    const cutPrefix = fragment.kind === 'cut' ? 'cut ' : ''
    const label = target.edgeId
      ? `Paste ${cutPrefix}${noun} on edge`
      : target.afterNodeId
        ? `Paste ${cutPrefix}connected ${noun}`
        : `Paste ${cutPrefix}${noun}`
    const message = fragment.nodes.length === 1
      ? `Pasted ${item} removed.`
      : `Pasted ${items} removed.`
    let offsetStep: number | undefined
    let position = target.position
    if (!target.edgeId && !target.afterNodeId && !target.position && fragment.kind === 'copy') {
      offsetStep = this.options.clipboard.nextPasteOffsetStep()
      position = this.resolveCollisionFreeCopyPosition(fragment, offsetStep)
    }

    const inserted = await this.insertFragment(fragment, label, message, {
      ...target,
      position,
      offsetStep,
    })
    if (inserted && fragment.kind === 'cut') {
      this.options.clipboard.consumeCut()
    }
  }

  private resolveCollisionFreeCopyPosition(
    fragment: GraphFragment,
    offsetStep: number,
  ): GraphPosition | undefined {
    const connectedIds = this.options.graph.getConnectedNodeIds()
    if (connectedIds.size === 0) {
      return undefined
    }

    const connectedPositions = this.options.graph.nodes
      .filter((node) => connectedIds.has(node.id) && node.position !== undefined)
      .map((node) => node.position!)
    if (connectedPositions.length === 0) {
      return undefined
    }

    const stepX = graphNodeWidth + 20
    const stepY = graphNodeHeight + 20
    const defaultOffset = 40 * offsetStep
    const overlapsConnected = fragment.nodes.some((source) => {
      if (!source.position) {
        return false
      }
      const px = source.position.x + defaultOffset
      const py = source.position.y + defaultOffset
      return connectedPositions.some((conn) =>
        px < conn.x + stepX
        && px + stepX > conn.x
        && py < conn.y + stepY
        && py + stepY > conn.y,
      )
    })
    if (!overlapsConnected) {
      return undefined
    }

    const positionedSources = fragment.nodes
      .map((node) => node.position)
      .filter((pos): pos is GraphPosition => pos !== undefined)
    const minSourceX = positionedSources.length > 0 ? Math.min(...positionedSources.map((p) => p.x)) : 0
    const minSourceY = positionedSources.length > 0 ? Math.min(...positionedSources.map((p) => p.y)) : 0
    const fragmentOffsets = fragment.nodes.map((node) =>
      node.position
        ? { x: node.position.x - minSourceX, y: node.position.y - minSourceY }
        : { x: 0, y: 0 },
    )
    const occupied = this.options.graph.nodes
      .map((node) => node.position)
      .filter((pos): pos is GraphPosition => pos !== undefined)
    const maxConnectedX = Math.max(...connectedPositions.map((p) => p.x))
    return findFreeFragmentPosition(occupied, fragmentOffsets, {
      x: maxConnectedX + graphNodeWidth + 32,
      y: minSourceY,
    })
  }

  private async insertFragment(
    fragment: GraphFragment,
    label: string,
    message: string,
    target: PasteTargetOptions = {},
  ): Promise<boolean> {
    if (target.edgeId && !this.options.graph.edges.some((edge) => edge.id === target.edgeId)) {
      return false
    }
    if (target.afterNodeId && !this.options.graph.getNode(target.afterNodeId)) {
      return false
    }

    const pasteOptions: PasteOptions = {
      position: target.position,
      offsetStep: target.offsetStep,
      transformNode: this.options.transformPastedNode,
    }
    const before = this.options.history.capture()
    const result = target.edgeId
      ? pasteFragmentOnEdge(this.options.graph, fragment, target.edgeId, pasteOptions)
      : target.afterNodeId
        ? pasteFragmentAfterNode(this.options.graph, fragment, target.afterNodeId, pasteOptions)
        : pasteFragment(this.options.graph, fragment, pasteOptions)
    if (result.nodeIds.length === 0) {
      this.options.onStatus('Nothing to paste.')
      return false
    }

    this.options.history.commit(label, message, before)
    if (target.edgeId) {
      this.options.onClearSelection()
    }
    const { item, items } = this.options.labels
    const count = result.nodeIds.length
    const nodeWord = count === 1 ? item : items
    const edgeWord = result.skippedEdges === 1 ? 'edge' : 'edges'
    const targetSuffix = target.edgeId ? ' on edge' : target.afterNodeId ? ' connected' : ''
    this.options.onStatus(result.skippedEdges > 0
      ? `Pasted ${count} ${nodeWord}${targetSuffix}; skipped ${result.skippedEdges} ${edgeWord}.`
      : `Pasted ${count} ${nodeWord}${targetSuffix}.`)

    try {
      await this.options.canvas.render()
    } catch (error) {
      console.error(error)
      this.options.onStatus(`Pasted the ${item}, but the canvas could not be rendered.`)
      return true
    }

    const pastedNodeIds = result.nodeIds.filter((id) => this.options.graph.getNode(id) !== undefined)
    if (pastedNodeIds.length === 0) {
      return true
    }
    this.options.canvas.highlightNodes?.(pastedNodeIds)
    this.options.onSelectNodes(pastedNodeIds)
    requestAnimationFrame(() => {
      if (this.options.canvas.revealNodes) {
        this.options.canvas.revealNodes(pastedNodeIds)
      } else {
        this.options.canvas.revealNode(pastedNodeIds[0])
      }
    })
    return true
  }
}
