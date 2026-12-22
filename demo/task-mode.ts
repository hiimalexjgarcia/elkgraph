import type {
  Graph,
  GraphEditorOptions,
  GraphNodeElement,
  NodeDecorationContext,
  NodeDetailsContent,
} from 'elkgraph'
import {
  getNodeProgress,
  isNodeCompleted,
  isTaskReady,
  normalizeTaskProgress,
  setTaskCompletion,
  setTaskProgress,
  type TaskNode,
} from './task-graph'

const checkboxClass = 'task-checkbox'
const checkboxHitClass = 'task-checkbox-hit'
const progressControlClass = 'task-progress-control'
const progressSliderClass = 'task-progress-slider'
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

function applyProgressVisual(
  element: GraphNodeElement,
  slider: HTMLInputElement,
  progress: number,
): void {
  const value = Number.isFinite(progress) ? Math.min(100, Math.max(0, Math.round(progress))) : 0
  element.style.setProperty('--task-progress', `${value}%`)
  const valueText = `${value}% complete`
  if (slider.getAttribute('aria-valuetext') !== valueText) {
    slider.setAttribute('aria-valuetext', valueText)
  }
  if (slider.title !== valueText) {
    slider.title = valueText
  }
}

function suppressStrayClickAfterSliderDrag(control: HTMLElement, pointerId: number): void {
  if (typeof window === 'undefined') {
    return
  }

  const cleanupEnd = (): void => {
    window.removeEventListener('pointerup', onPointerEnd, true)
    window.removeEventListener('pointercancel', onPointerEnd, true)
  }

  const onPointerEnd = (endEvent: PointerEvent): void => {
    if (endEvent.pointerId !== pointerId) {
      return
    }
    cleanupEnd()
    const releasedInside = typeof Node !== 'undefined'
      && endEvent.target instanceof Node
      && control.contains(endEvent.target)
    if (releasedInside) {
      return
    }

    let cleanupTimer: number | undefined
    const suppressClick = (clickEvent: MouseEvent): void => {
      clickEvent.preventDefault()
      clickEvent.stopPropagation()
      clickEvent.stopImmediatePropagation()
      window.removeEventListener('click', suppressClick, true)
      if (cleanupTimer !== undefined) {
        window.clearTimeout(cleanupTimer)
      }
    }
    window.addEventListener('click', suppressClick, true)
    cleanupTimer = window.setTimeout(() => {
      window.removeEventListener('click', suppressClick, true)
    }, 0)
  }

  window.addEventListener('pointerup', onPointerEnd, true)
  window.addEventListener('pointercancel', onPointerEnd, true)
}

function ensureSlider(
  element: GraphNodeElement,
  context: NodeDecorationContext<TaskNode>,
): HTMLInputElement {
  const existing = element.querySelector<HTMLInputElement>(
    `:scope > .${progressControlClass} > .${progressSliderClass}`,
  )
  if (existing) {
    return existing
  }

  const control = document.createElement('div')
  control.className = progressControlClass
  control.dataset.graphEdit = 'ignore'

  const slider = document.createElement('input')
  slider.type = 'range'
  slider.className = progressSliderClass
  slider.min = '0'
  slider.max = '100'
  slider.step = '1'
  slider.value = '0'

  slider.addEventListener('pointerdown', (event) => {
    suppressStrayClickAfterSliderDrag(control, event.pointerId)
  })

  // Preview progress visually during drag without mutating the model so undo
  // captures the pre-drag value when `change` commits.
  slider.addEventListener('input', () => {
    const raw = Number(slider.value)
    const previewProgress = Number.isFinite(raw) ? Math.min(100, Math.max(0, Math.round(raw))) : 0
    applyProgressVisual(element, slider, previewProgress)
  })

  slider.addEventListener('change', () => {
    const node = context.graph.getNode(element.id)
    if (!node || !isTaskReady(context.graph, node.id) || isNodeCompleted(node)) {
      return
    }
    const raw = Number(slider.value)
    const nextProgress = Number.isFinite(raw) ? Math.min(100, Math.max(0, Math.round(raw))) : 0
    const previousProgress = getNodeProgress(node)
    if (nextProgress === previousProgress && nextProgress < 100) {
      applyProgressVisual(element, slider, previousProgress)
      return
    }

    if (nextProgress >= 100) {
      const previouslyBlockedIds = new Set(
        context.graph.nodes
          .filter((candidate) => !isTaskReady(context.graph, candidate.id))
          .map((candidate) => candidate.id),
      )
      const sliderHadFocus = typeof document !== 'undefined' && document.activeElement === slider
      context.recordHistory('Complete task', 'Completion restored.', () => {
        setTaskProgress(context.graph, node.id, 100)
      })
      context.refreshNodes()
      if (sliderHadFocus) {
        element
          .querySelector<HTMLInputElement>(`:scope > .${checkboxHitClass} > .${checkboxClass}`)
          ?.focus()
      }
      const announcement = formatTaskUnlockAnnouncement(context.graph, previouslyBlockedIds)
      if (announcement) {
        context.setStatus(announcement, { transient: true })
      }
      return
    }

    context.recordHistory('Update task progress', 'Task progress restored.', () => {
      setTaskProgress(context.graph, node.id, nextProgress)
    })
    context.refreshNodes()
    context.setStatus(`"${node.label}" ${nextProgress}% complete.`, { transient: true })
  })

  control.appendChild(slider)
  element.appendChild(control)
  return slider
}

function getTaskAriaLabel(node: TaskNode, graph: Graph<TaskNode>): string {
  const completed = isNodeCompleted(node)
  const ready = isTaskReady(graph, node.id)
  const status = completed
    ? 'complete'
    : ready
      ? (() => {
        const progress = getNodeProgress(node)
        return progress > 0 ? `${progress}% complete` : 'ready'
      })()
      : 'waiting for predecessors'
  return `Task: ${node.label} (${status})`
}

function getTaskDetails(node: TaskNode, graph: Graph<TaskNode>): NodeDetailsContent {
  const subtitle = isNodeCompleted(node)
    ? 'Complete'
    : isTaskReady(graph, node.id)
      ? (() => {
        const progress = getNodeProgress(node)
        return progress > 0 ? `${progress}% complete` : 'Ready to start'
      })()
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
  const slider = ensureSlider(element, context)
  const completed = isNodeCompleted(node)
  const ready = isTaskReady(context.graph, node.id)
  const active = ready && !completed
  const progress = getNodeProgress(node)

  element.classList.toggle('task-blocked', !ready)
  element.classList.toggle('task-ready', active)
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

  if (slider.parentElement) {
    slider.parentElement.hidden = !active
  }
  slider.disabled = !active
  slider.tabIndex = active ? 0 : -1
  if (active) {
    const sliderLabel = `Progress for "${node.label}"`
    if (slider.getAttribute('aria-label') !== sliderLabel) {
      slider.setAttribute('aria-label', sliderLabel)
    }
    slider.value = String(progress)
    applyProgressVisual(element, slider, progress)
  } else {
    element.style.removeProperty('--task-progress')
    slider.value = completed ? '100' : '0'
    slider.removeAttribute('aria-valuetext')
    slider.title = ''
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
        node.progress = 0
      } else {
        node.progress = normalizeTaskProgress(node.progress, isNodeCompleted(node))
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
