import type {
  Graph,
  GraphEditorOptions,
  GraphNodeElement,
  NodeDecorationContext,
  NodeDetailsContent,
} from 'elkgraph'
import { isNodeCompleted, isTaskReady, setTaskCompletion, type TaskNode } from './task-graph'

const checkboxClass = 'task-checkbox'
const checkboxHitClass = 'task-checkbox-hit'
const blockedTitle = 'Complete predecessor tasks to unlock this task.'

/** Format the summary of completed tasks for the status row, or empty string when no tasks exist. */
export function formatTaskProgress(graph: Graph<TaskNode>): string {
  const total = graph.nodes.length
  if (total === 0) {
    return ''
  }
  const completed = graph.nodes.filter((node) => isNodeCompleted(node)).length
  return `${completed} / ${total} complete`
}

/** Build an announcement when completing a task unlocks downstream tasks or completes the graph. */
export function formatTaskUnlockAnnouncement(
  graph: Graph<TaskNode>,
  previouslyBlockedIds: ReadonlySet<string>,
): string | undefined {
  if (graph.nodes.length > 0 && graph.nodes.every((node) => isNodeCompleted(node))) {
    return `All ${graph.nodes.length} tasks complete!`
  }
  const unlocked = graph.nodes.filter(
    (node) => previouslyBlockedIds.has(node.id)
      && isTaskReady(graph, node.id)
      && !isNodeCompleted(node),
  )
  if (unlocked.length === 1) {
    return `"${unlocked[0].label}" unlocked.`
  }
  if (unlocked.length > 1) {
    return `${unlocked.length} tasks unlocked.`
  }
  return undefined
}

/** Build an announcement when unchecking a task also unchecks completed dependent tasks. */
export function formatTaskUncheckAnnouncement(
  uncheckedDependents: readonly TaskNode[],
): string | undefined {
  if (uncheckedDependents.length === 1) {
    return `Also unchecked "${uncheckedDependents[0].label}".`
  }
  if (uncheckedDependents.length > 1) {
    return `Also unchecked ${uncheckedDependents.length} dependent tasks.`
  }
  return undefined
}

function ensureCheckbox(
  element: GraphNodeElement,
  context: NodeDecorationContext<TaskNode>,
): HTMLInputElement {
  const existing = element.querySelector<HTMLInputElement>(
    `:scope > .${checkboxHitClass} > .${checkboxClass}`,
  )
  if (existing) {
    return existing
  }

  element.classList.add('task-mode')
  // A label gives the visually small checkbox a comfortable 44px touch target
  // in the node's leading slot.
  const hitArea = document.createElement('label')
  hitArea.className = checkboxHitClass
  hitArea.slot = 'start'
  hitArea.dataset.graphEdit = 'ignore'

  const checkbox = document.createElement('input')
  checkbox.type = 'checkbox'
  checkbox.className = checkboxClass
  checkbox.addEventListener('change', () => {
    const node = context.graph.getNode(element.id)
    if (!node) {
      return
    }
    const completed = checkbox.checked
    const previouslyBlockedIds = new Set(
      context.graph.nodes
        .filter((candidate) => !isTaskReady(context.graph, candidate.id))
        .map((candidate) => candidate.id),
    )
    let uncheckedDependents: TaskNode[] = []
    context.recordHistory('Toggle task completion', 'Completion restored.', () => {
      uncheckedDependents = setTaskCompletion(context.graph, node.id, completed)
    })
    // Readiness and completion of dependent tasks can change, so re-sync every node.
    context.refreshNodes()
    if (completed) {
      const announcement = formatTaskUnlockAnnouncement(context.graph, previouslyBlockedIds)
      if (announcement) {
        context.setStatus(announcement, { transient: true })
      }
    } else {
      const announcement = formatTaskUncheckAnnouncement(uncheckedDependents)
      if (announcement) {
        context.setStatus(announcement, { transient: true })
      }
    }
  })

  hitArea.appendChild(checkbox)
  element.appendChild(hitArea)
  return checkbox
}

function getTaskAriaLabel(node: TaskNode, graph: Graph<TaskNode>): string {
  const completed = isNodeCompleted(node)
  const ready = isTaskReady(graph, node.id)
  const status = completed ? 'complete' : ready ? 'ready' : 'waiting for predecessors'
  return `Task: ${node.label} (${status})`
}

function getTaskDetails(node: TaskNode, graph: Graph<TaskNode>): NodeDetailsContent {
  const subtitle = isNodeCompleted(node)
    ? 'Complete'
    : isTaskReady(graph, node.id)
      ? 'Ready to start'
      : 'Waiting for predecessors'
  return {
    subtitle,
    ariaLabel: 'Task details',
  }
}

function decorateTaskNode(
  element: GraphNodeElement,
  node: TaskNode,
  context: NodeDecorationContext<TaskNode>,
): void {
  const checkbox = ensureCheckbox(element, context)
  const completed = isNodeCompleted(node)
  const ready = isTaskReady(context.graph, node.id)

  element.classList.toggle('task-blocked', !ready)
  element.classList.toggle('task-ready', ready && !completed)
  element.classList.toggle('task-complete', completed)
  checkbox.parentElement?.classList.toggle('task-checkbox-hit--blocked', !ready)

  checkbox.checked = completed
  checkbox.disabled = !ready
  checkbox.title = ready ? '' : blockedTitle
  const checkboxLabel = completed
    ? `Mark "${node.label}" incomplete`
    : `Mark "${node.label}" complete`
  if (checkbox.getAttribute('aria-label') !== checkboxLabel) {
    checkbox.setAttribute('aria-label', checkboxLabel)
  }

  if (ready) {
    element.removeAttribute('aria-description')
  } else {
    element.setAttribute('aria-description', blockedTitle)
  }
}

/**
 * Demo-only task behaviour plugged into `GraphEditor` via the library's
 * leading slot, `decorateNode`, `getNodeAriaLabel`, and `getNodeDetails` hooks.
 */
export function createTaskModeOptions(): Pick<
  GraphEditorOptions<TaskNode>,
  'nodeRole' | 'getNodeAriaLabel' | 'getNodeDetails' | 'decorateNode' | 'transformPastedNode'
> {
  return {
    nodeRole: 'group',
    getNodeAriaLabel: getTaskAriaLabel,
    getNodeDetails: getTaskDetails,
    decorateNode: decorateTaskNode,
    transformPastedNode: (node, kind) => {
      if (kind === 'copy') {
        node.completed = false
      }
    },
  }
}

/** Mount a live task completion counter (`N / M complete`) inside the editor status row. */
export function mountTaskProgressIndicator(
  root: HTMLElement,
  graph: Graph<TaskNode>,
): { refresh: () => void; dispose: () => void } {
  const statusRow = root.querySelector<HTMLElement>('.graph-status-row')
  const badge = document.createElement('span')
  badge.id = 'task-progress-status'
  badge.className = 'small text-secondary task-progress-status'
  badge.setAttribute('aria-live', 'polite')

  if (statusRow) {
    const insertionAnchor = statusRow.querySelector<HTMLElement>(
      '[data-graph-role="clipboard-status"], [data-graph-role="selection-status"]',
    )
    if (insertionAnchor) {
      statusRow.insertBefore(badge, insertionAnchor)
    } else {
      statusRow.appendChild(badge)
    }
  }

  const refresh = (): void => {
    const text = formatTaskProgress(graph)
    badge.textContent = text
    badge.hidden = text.length === 0
  }
  refresh()

  return {
    refresh,
    dispose: () => badge.remove(),
  }
}
