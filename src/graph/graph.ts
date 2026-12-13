import { parseGraphData } from './graph-serialization'

/** A point in canvas space. */
export interface Point {
  x: number
  y: number
}

/** Alias kept for readability at call sites that deal with graph positions. */
export type GraphPosition = Point

export interface GraphNode {
  id: string
  label: string
  position?: GraphPosition
}

export interface GraphEdge {
  id: string
  sourceNodeId: string
  targetNodeId: string
}

/** Return `base`, or `base 2`, `base 3`, ... if `base` already exists. */
export function nextUniqueLabel(base: string, existingLabels: Iterable<string>): string {
  const existing = existingLabels instanceof Set ? existingLabels : new Set(existingLabels)
  if (!existing.has(base)) {
    return base
  }
  for (let i = 2; i < 10000; i += 1) {
    const candidate = `${base} ${i}`
    if (!existing.has(candidate)) {
      return candidate
    }
  }
  return `${base} ${crypto.randomUUID().slice(0, 4)}`
}

export interface GraphOptions<TNode extends GraphNode = GraphNode> {
  /** Default label base used by `addNode()`, e.g. `'New node'` or `'New task'`. */
  defaultNodeLabel?: string
  /** Optional normalizer applied to initial, added, and replaced nodes. */
  normalizeNode?: (node: GraphNode) => TNode
}

/** In-memory graph model: nodes and directed edges. */
export class Graph<TNode extends GraphNode = GraphNode> {
  readonly nodes: TNode[]
  readonly edges: GraphEdge[]
  private readonly defaultNodeLabel: string
  private readonly normalizeNode: (node: GraphNode) => TNode

  constructor(
    nodes: Array<GraphNode | TNode>,
    edges: GraphEdge[],
    options: GraphOptions<TNode> = {},
  ) {
    this.defaultNodeLabel = options.defaultNodeLabel ?? 'New node'
    this.normalizeNode = options.normalizeNode ?? ((node) => node as TNode)
    this.nodes = options.normalizeNode
      ? nodes.map((node) => options.normalizeNode!(node))
      : (nodes as TNode[])
    this.edges = edges
  }

  /** Find a node by id. */
  getNode(id: string): TNode | undefined {
    return this.nodes.find((node) => node.id === id)
  }

  /** Edges that point at the node (its direct predecessors). */
  getIncomingEdges(id: string): GraphEdge[] {
    return this.edges.filter((edge) => edge.targetNodeId === id)
  }

  /** Edges that leave the node (its direct successors). */
  getOutgoingEdges(id: string): GraphEdge[] {
    return this.edges.filter((edge) => edge.sourceNodeId === id)
  }

  /** Ids of the node's direct predecessors. */
  getPredecessorIds(id: string): string[] {
    return this.getIncomingEdges(id).map((edge) => edge.sourceNodeId)
  }

  /** Ids of the node's direct successors. */
  getSuccessorIds(id: string): string[] {
    return this.getOutgoingEdges(id).map((edge) => edge.targetNodeId)
  }

  addNode(position?: GraphPosition): TNode {
    const label = nextUniqueLabel(
      this.defaultNodeLabel,
      this.nodes.map((node) => node.label),
    )
    const baseNode: GraphNode = { id: crypto.randomUUID(), label }
    if (position) {
      baseNode.position = position
    }
    const node = this.normalizeNode(baseNode)
    this.nodes.push(node)
    return node
  }

  addEdge(sourceNodeId: string, targetNodeId: string): GraphEdge {
    for (const id of [sourceNodeId, targetNodeId]) {
      if (!this.nodes.some((node) => node.id === id)) {
        throw new Error(`Cannot connect unknown node "${id}"`)
      }
    }

    if (this.wouldCreateDuplicate(sourceNodeId, targetNodeId)) {
      throw new Error(`Cannot connect "${sourceNodeId}" to "${targetNodeId}": an edge already exists`)
    }

    if (this.wouldCreateCycle(sourceNodeId, targetNodeId)) {
      throw new Error(`Cannot connect "${sourceNodeId}" to "${targetNodeId}": that would create a cycle`)
    }

    const edge = { id: crypto.randomUUID(), sourceNodeId, targetNodeId }
    this.edges.push(edge)
    return edge
  }

  wouldCreateDuplicate(sourceNodeId: string, targetNodeId: string): boolean {
    return this.edges.some(
      (edge) => edge.sourceNodeId === sourceNodeId && edge.targetNodeId === targetNodeId,
    )
  }

  wouldCreateCycle(sourceNodeId: string, targetNodeId: string): boolean {
    return this.isReachable(targetNodeId, sourceNodeId)
  }

  /**
   * Depth-first search from `startNodeId` to `goalNodeId`, optionally ignoring
   * one edge. Returns true when the goal is reachable (including when start and
   * goal are the same node).
   */
  private isReachable(startNodeId: string, goalNodeId: string, skipEdge?: GraphEdge): boolean {
    if (startNodeId === goalNodeId) {
      return true
    }

    const visited = new Set<string>()
    const stack: string[] = [startNodeId]
    while (stack.length > 0) {
      const current = stack.pop() as string
      if (current === goalNodeId) {
        return true
      }
      if (visited.has(current)) {
        continue
      }
      visited.add(current)
      for (const edge of this.edges) {
        if (edge !== skipEdge && edge.sourceNodeId === current) {
          stack.push(edge.targetNodeId)
        }
      }
    }
    return false
  }

  getConnectedNodeIds(): Set<string> {
    return new Set(
      this.edges.flatMap(({ sourceNodeId, targetNodeId }) => [sourceNodeId, targetNodeId]),
    )
  }

  /**
   * Returns the ids of edges that are redundant: an edge source→target is
   * redundant when the target is still reachable from the source through other
   * edges (i.e. removing it would not change reachability). This is the
   * transitive reduction of the DAG. For example, with C→A, C→B and B→A, the
   * C→A edge is redundant because C→B→A already connects them.
   */
  findRedundantEdgeIds(): Set<string> {
    return new Set(
      this.edges
        .filter((edge) => this.isReachable(edge.sourceNodeId, edge.targetNodeId, edge))
        .map((edge) => edge.id),
    )
  }

  removeNode(id: string): void {
    const nodeIndex = this.nodes.findIndex((node) => node.id === id)
    if (nodeIndex === -1) {
      throw new Error(`Cannot remove unknown node "${id}"`)
    }

    const predecessors = this.edges
      .filter((edge) => edge.targetNodeId === id)
      .map((edge) => edge.sourceNodeId)
    const successors = this.edges
      .filter((edge) => edge.sourceNodeId === id)
      .map((edge) => edge.targetNodeId)

    this.nodes.splice(nodeIndex, 1)
    for (let edgeIndex = this.edges.length - 1; edgeIndex >= 0; edgeIndex -= 1) {
      const edge = this.edges[edgeIndex]
      if (edge.sourceNodeId === id || edge.targetNodeId === id) {
        this.edges.splice(edgeIndex, 1)
      }
    }

    for (const source of predecessors) {
      for (const target of successors) {
        if (source === target) {
          continue
        }
        try {
          this.addEdge(source, target)
        } catch {
          // Ignore duplicate/cycle failures.
        }
      }
    }
  }

  removeEdge(id: string): void {
    const edgeIndex = this.edges.findIndex((edge) => edge.id === id)
    if (edgeIndex === -1) {
      throw new Error(`Cannot remove unknown edge "${id}"`)
    }

    this.edges.splice(edgeIndex, 1)
  }

  updateNodeLabel(id: string, label: string): void {
    const node = this.nodes.find(({ id: nodeId }) => nodeId === id)
    if (!node) {
      throw new Error(`Cannot update label for unknown node "${id}"`)
    }

    node.label = label
  }

  updateNodePosition(id: string, position: GraphPosition): void {
    const node = this.nodes.find(({ id: nodeId }) => nodeId === id)
    if (!node) {
      throw new Error(`Cannot update position for unknown node "${id}"`)
    }

    node.position = position
  }

  /** Replace all nodes and edges in place after validating DAG invariants. */
  replace(
    nodes: ReadonlyArray<GraphNode | (GraphNode & Record<string, unknown>)>,
    edges: ReadonlyArray<GraphEdge>,
  ): void {
    const result = parseGraphData({ nodes, edges })
    if (!result.ok) {
      throw new Error(result.error)
    }
    const normalized = result.data.nodes.map((node) => this.normalizeNode(node))
    this.nodes.splice(0, this.nodes.length, ...normalized)
    this.edges.splice(0, this.edges.length, ...result.data.edges)
  }
}
