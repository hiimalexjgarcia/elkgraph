import {
  Graph,
  type GraphEdge,
  type GraphNode,
} from 'elkgraph'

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
 * Return the IDs of all tasks that transitively depend on `taskId`
 * (every reachable successor, excluding `taskId` itself).
 */
export function getDependentTaskIds(graph: Graph, taskId: string): string[] {
  const visited = new Set<string>([taskId])
  const dependents: string[] = []
  const queue: string[] = [taskId]

  while (queue.length > 0) {
    const currentId = queue.shift()!
    for (const successorId of graph.getSuccessorIds(currentId)) {
      if (visited.has(successorId)) {
        continue
      }
      visited.add(successorId)
      dependents.push(successorId)
      queue.push(successorId)
    }
  }

  return dependents
}

/**
 * Set a task's completion state. When marking a task incomplete (`false`),
 * every task that transitively depends on it is also marked incomplete.
 * Returns the dependent tasks whose completion changed from `true` to `false`.
 */
export function setTaskCompletion(
  graph: Graph<TaskNode>,
  taskId: string,
  completed: boolean,
): TaskNode[] {
  const node = graph.getNode(taskId)
  if (!node) {
    return []
  }

  node.completed = completed
  if (completed) {
    return []
  }

  const uncheckedDependents: TaskNode[] = []
  for (const dependentId of getDependentTaskIds(graph, taskId)) {
    const dependent = graph.getNode(dependentId)
    if (!dependent) {
      continue
    }
    if (isNodeCompleted(dependent)) {
      dependent.completed = false
      uncheckedDependents.push(dependent)
    } else {
      dependent.completed = false
    }
  }
  return uncheckedDependents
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
