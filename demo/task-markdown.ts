import type { Graph } from 'elkgraph'
import { getNodeProgress, isNodeCompleted, isTaskReady, type TaskNode } from './task-graph'

/** Structured representation of a task item in topological Markdown output. */
export interface TaskMarkdownItem {
  id: string
  label: string
  completed: boolean
  /** Active completion percentage (100 when completed, 0..99 when active, 0 when blocked). */
  progress: number
  dependencies: string[]
}

/** Formatting options for `formatTaskGraphMarkdown()`. */
export interface TaskMarkdownOptions {
  title?: string
}

/**
 * Sort tasks in topological dependency order using wave-based Kahn's algorithm.
 * Ties within each dependency wave preserve the original `graph.nodes` order.
 */
export function sortTasksTopologically(graph: Graph<TaskNode>): TaskNode[] {
  const nodeById = new Map<string, TaskNode>()
  const indexById = new Map<string, number>()
  const outgoing = new Map<string, Set<string>>()
  const inDegree = new Map<string, number>()

  graph.nodes.forEach((node, index) => {
    nodeById.set(node.id, node)
    indexById.set(node.id, index)
    outgoing.set(node.id, new Set())
    inDegree.set(node.id, 0)
  })

  for (const edge of graph.edges) {
    if (
      edge.sourceNodeId === edge.targetNodeId
      || !nodeById.has(edge.sourceNodeId)
      || !nodeById.has(edge.targetNodeId)
    ) {
      continue
    }
    const targets = outgoing.get(edge.sourceNodeId)!
    if (!targets.has(edge.targetNodeId)) {
      targets.add(edge.targetNodeId)
      inDegree.set(edge.targetNodeId, (inDegree.get(edge.targetNodeId) ?? 0) + 1)
    }
  }

  let currentWave: string[] = []
  for (const node of graph.nodes) {
    if ((inDegree.get(node.id) ?? 0) === 0) {
      currentWave.push(node.id)
    }
  }

  const ordered: TaskNode[] = []
  const visited = new Set<string>()

  while (currentWave.length > 0) {
    const nextWave: string[] = []
    for (const id of currentWave) {
      if (visited.has(id)) {
        continue
      }
      visited.add(id)
      const node = nodeById.get(id)
      if (node) {
        ordered.push(node)
      }
      for (const targetId of outgoing.get(id) ?? []) {
        const nextDegree = (inDegree.get(targetId) ?? 0) - 1
        inDegree.set(targetId, nextDegree)
        if (nextDegree === 0) {
          nextWave.push(targetId)
        }
      }
    }
    nextWave.sort((a, b) => indexById.get(a)! - indexById.get(b)!)
    currentWave = nextWave
  }

  // Defensive fallback so cyclic inputs never drop tasks.
  if (ordered.length < graph.nodes.length) {
    for (const node of graph.nodes) {
      if (!visited.has(node.id)) {
        ordered.push(node)
      }
    }
  }

  return ordered
}

function formatInlineText(text: string, fallback: string): string {
  const normalized = text.replace(/\s*\r?\n\s*/g, ' ').trim()
  return normalized.length > 0 ? normalized : fallback
}

function escapeMarkdownEmphasis(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\*/g, '\\*')
}

/** Build topologically ordered task items with their direct dependency labels. */
export function buildTaskMarkdownItems(graph: Graph<TaskNode>): TaskMarkdownItem[] {
  const ordered = sortTasksTopologically(graph)
  const nodeById = new Map<string, TaskNode>()
  const topoIndex = new Map<string, number>()

  ordered.forEach((node, index) => {
    nodeById.set(node.id, node)
    topoIndex.set(node.id, index)
  })

  return ordered.map((node) => {
    const predecessorIds = Array.from(new Set(graph.getPredecessorIds(node.id)))
      .filter((predId) => predId !== node.id && nodeById.has(predId))
      .sort((a, b) => topoIndex.get(a)! - topoIndex.get(b)!)

    const dependencies = predecessorIds.map((predId) => {
      const pred = nodeById.get(predId)!
      return formatInlineText(pred.label, pred.id)
    })

    const completed = isNodeCompleted(node)
    const progress = completed
      ? 100
      : isTaskReady(graph, node.id)
        ? getNodeProgress(node)
        : 0

    return {
      id: node.id,
      label: formatInlineText(node.label, node.id),
      completed,
      progress,
      dependencies,
    }
  })
}

/** Format a `TaskGraph` as GitHub-Flavored Markdown ordered topologically. */
export function formatTaskGraphMarkdown(
  graph: Graph<TaskNode>,
  options: TaskMarkdownOptions = {},
): string {
  const title = formatInlineText(options.title ?? 'Task graph', 'Task graph')
  const items = buildTaskMarkdownItems(graph)

  if (items.length === 0) {
    return `# ${title}\n\n_No tasks yet._`
  }

  const lines = items.map((item) => {
    const check = item.completed ? 'x' : ' '
    const progressSuffix = !item.completed && item.progress > 0
      ? ` (${item.progress}% complete)`
      : ''
    const depsSuffix = item.dependencies.length > 0
      ? ` *(depends on: ${item.dependencies.map(escapeMarkdownEmphasis).join(', ')})*`
      : ''
    return `- [${check}] ${item.label}${progressSuffix}${depsSuffix}`
  })

  return `# ${title}\n\n${lines.join('\n')}`
}
