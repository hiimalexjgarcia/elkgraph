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
  /** Integer completion percentage from 0 to 100 (100 when completed). */
  progress: number
}

/** Nodes may be created without completion flags; anything not `true` is incomplete. */
export interface TaskNodeInput extends GraphNode {
  completed?: boolean
  progress?: number
}

/** True when a node has been explicitly marked complete. */
export function isNodeCompleted(node: GraphNode): boolean {
  return (node as Partial<TaskNode>).completed === true
}

/** Normalize a task progress value into an integer percentage matching completion state. */
export function normalizeTaskProgress(value: unknown, completed: boolean): number {
  if (completed) {
    return 100
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.min(99, Math.max(0, Math.round(value)))
  }
  return 0
}

/** Return a node's normalized completion percentage (0..100). */
export function getNodeProgress(node: GraphNode): number {
  return normalizeTaskProgress((node as Partial<TaskNode>).progress, isNodeCompleted(node))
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
  node.progress = completed ? 100 : 0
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
      dependent.progress = 0
      uncheckedDependents.push(dependent)
    } else {
      dependent.completed = false
      dependent.progress = normalizeTaskProgress(dependent.progress, false)
    }
  }
  return uncheckedDependents
}

/**
 * Set a task's progress percentage (0..100). Reaching 100% completes a ready task;
 * lowering a completed task below 100% unchecks it and cascades to dependents.
 * Blocked incomplete tasks are capped at 99%.
 */
export function setTaskProgress(
  graph: Graph<TaskNode>,
  taskId: string,
  progress: number,
): { completedChanged: boolean; uncheckedDependents: TaskNode[] } {
  const node = graph.getNode(taskId)
  if (!node) {
    return { completedChanged: false, uncheckedDependents: [] }
  }

  const next = typeof progress === 'number' && Number.isFinite(progress)
    ? Math.min(100, Math.max(0, Math.round(progress)))
    : 0

  if (next >= 100) {
    if (!isTaskReady(graph, taskId) && !isNodeCompleted(node)) {
      node.progress = 99
      return { completedChanged: false, uncheckedDependents: [] }
    }
    const wasCompleted = isNodeCompleted(node)
    node.completed = true
    node.progress = 100
    return { completedChanged: !wasCompleted, uncheckedDependents: [] }
  }

  if (isNodeCompleted(node)) {
    const uncheckedDependents = setTaskCompletion(graph, taskId, false)
    node.progress = next
    return { completedChanged: true, uncheckedDependents }
  }

  node.progress = next
  return { completedChanged: false, uncheckedDependents: [] }
}

/**
 * Graph variant for the demo that gives every node a completion flag, progress
 * percentage, and task-like labels. The library `Graph` provides generic
 * label/normalizer hooks.
 */
export class TaskGraph extends Graph<TaskNode> {
  constructor(nodes: TaskNodeInput[], edges: GraphEdge[]) {
    super(nodes, edges, {
      defaultNodeLabel: 'New task',
      normalizeNode: (node) => {
        const input = node as TaskNodeInput
        const completed = input.completed === true
        return {
          ...node,
          completed,
          progress: normalizeTaskProgress(input.progress, completed),
        }
      },
    })
  }
}
