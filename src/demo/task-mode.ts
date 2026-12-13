import type { NodeDecorationContext } from '../lib/app/graph-canvas'
import type { GraphEditorOptions } from '../lib/app/graph-editor'
import type { Graph } from '../lib/graph/graph'
import type { NodeDetailsContent } from '../lib/ui/graph-node-details-popover'
import type { GraphNodeElement } from '../lib/ui/graph-node-element'
import { isNodeCompleted, isTaskReady, type TaskNode } from './task-graph'

const checkboxClass = 'task-checkbox'
const checkboxHitClass = 'task-checkbox-hit'
const blockedTitle = 'Complete predecessor tasks to unlock this task.'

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
    context.recordHistory('Toggle task completion', 'Completion restored.', () => {
      node.completed = completed
    })
    // Readiness of every dependent task can change, so re-sync every node.
    context.refreshNodes()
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
