import {
  Graph,
  type GraphEdge,
  type GraphNode,
  type GraphPosition,
} from '../lib/graph/graph'

/**
 * Demo-only task state layered on top of the generic graph model. The extra
 * property lives on the node object itself, so the demo's JSON persistence
 * keeps it without any library support.
 */
export interface TaskNode extends GraphNode {
  completed: boolean
}

/** Nodes may be created without a completion flag; anything not `true` is incomplete. */
export interface TaskNodeInput extends GraphNode {
  completed?: boolean
}

/** True when a node has been explicitly marked complete. */
export function isNodeCompleted(node: GraphNode): boolean {
  return (node as Partial<TaskNode>).completed === true
}

/**
 * A task is ready when every direct predecessor is complete. Tasks without
 * predecessors are ready immediately.
 */
export function isTaskReady(graph: Graph, taskId: string): boolean {
  const completedIds = new Set(
    graph.nodes.filter(isNodeCompleted).map((node) => node.id),
  )
  return graph
    .getIncomingEdges(taskId)
    .every((edge) => completedIds.has(edge.sourceNodeId))
}

/**
 * Graph variant for the demo that gives every node a completion flag and
 * task-like labels. The library `Graph` remains unchanged.
 */
export class TaskGraph extends Graph {
  constructor(nodes: TaskNodeInput[], edges: GraphEdge[]) {
    super(nodes, edges)
    this.normalizeTaskNodes()
  }

  override replace(nodes: TaskNodeInput[], edges: GraphEdge[]): void {
    super.replace(nodes, edges)
    this.normalizeTaskNodes()
  }

  private normalizeTaskNodes(): void {
    for (const node of this.nodes) {
      const input = node as TaskNodeInput
      ;(node as TaskNode).completed = input.completed === true
    }
  }

  override addNode(position?: GraphPosition): GraphNode {
    const node = super.addNode(position)
    this.updateNodeLabel(node.id, this.nextTaskLabel())
    ;(node as TaskNode).completed = false
    return node
  }

  private nextTaskLabel(): string {
    const base = 'New task'
    const existing = new Set(this.nodes.map((node) => node.label))
    if (!existing.has(base)) return base
    for (let i = 2; i < 10000; i += 1) {
      const candidate = `${base} ${i}`
      if (!existing.has(candidate)) return candidate
    }
    return `${base} ${crypto.randomUUID().slice(0, 4)}`
  }
}
