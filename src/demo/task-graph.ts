import {
  Graph,
  type GraphEdge,
  type GraphNode,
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
 * task-like labels. The library `Graph` provides generic label/normalizer hooks.
 */
export class TaskGraph extends Graph<TaskNode> {
  constructor(nodes: TaskNodeInput[], edges: GraphEdge[]) {
    super(nodes, edges, {
      defaultNodeLabel: 'New task',
      normalizeNode: (node) => ({
        ...node,
        completed: (node as TaskNodeInput).completed === true,
      }),
    })
  }
}
