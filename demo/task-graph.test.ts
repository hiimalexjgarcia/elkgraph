import { describe, expect, it } from 'vitest'
import { exportGraphJson, GraphHistory, parseGraphJson } from 'elkgraph'
import {
  getDependentTaskIds,
  isNodeCompleted,
  isTaskReady,
  setTaskCompletion,
  TaskGraph,
  type TaskNode,
} from './task-graph'
import {
  createTaskModeOptions,
  formatTaskProgress,
  formatTaskUncheckAnnouncement,
  formatTaskUnlockAnnouncement,
} from './task-mode'

function buildTaskGraph(): TaskGraph {
  return new TaskGraph(
    [
      { id: 'a', label: 'A', completed: false },
      { id: 'b', label: 'B', completed: false },
      { id: 'c', label: 'C', completed: false },
      { id: 'd', label: 'D', completed: false },
    ],
    [
      { id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' },
      { id: 'ac', sourceNodeId: 'a', targetNodeId: 'c' },
      { id: 'bd', sourceNodeId: 'b', targetNodeId: 'd' },
      { id: 'cd', sourceNodeId: 'c', targetNodeId: 'd' },
    ],
  )
}

function setCompleted(graph: TaskGraph, id: string, completed: boolean): void {
  const node = graph.nodes.find((candidate) => candidate.id === id)
  if (!node) {
    throw new Error(`Unknown node "${id}"`)
  }
  Object.assign(node, { completed })
}

describe('demo task readiness', () => {
  it('treats tasks without predecessors as ready', () => {
    expect(isTaskReady(buildTaskGraph(), 'a')).toBe(true)
  })

  it('requires every direct predecessor to be complete', () => {
    const graph = buildTaskGraph()

    expect(isTaskReady(graph, 'b')).toBe(false)
    expect(isTaskReady(graph, 'd')).toBe(false)

    setCompleted(graph, 'a', true)
    expect(isTaskReady(graph, 'b')).toBe(true)

    setCompleted(graph, 'b', true)
    expect(isTaskReady(graph, 'd')).toBe(false)

    setCompleted(graph, 'c', true)
    expect(isTaskReady(graph, 'd')).toBe(true)

    setCompleted(graph, 'c', false)
    expect(isTaskReady(graph, 'd')).toBe(false)
  })
})

describe('TaskGraph', () => {
  it('normalizes missing completion flags to incomplete', () => {
    const graph = new TaskGraph(
      [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B', completed: true },
      ],
      [],
    )

    expect(isNodeCompleted(graph.nodes[0])).toBe(false)
    expect(isNodeCompleted(graph.nodes[1])).toBe(true)
  })

  it('creates incomplete tasks with task-like labels', () => {
    const graph = new TaskGraph([], [])

    const first = graph.addNode()
    const second = graph.addNode()

    expect(first.label).toBe('New task')
    expect(second.label).toBe('New task 2')
    expect(isNodeCompleted(first)).toBe(false)
    expect(isNodeCompleted(second)).toBe(false)
  })

  it('normalizes completion flags when replacing the graph', () => {
    const graph = new TaskGraph([{ id: 'old', label: 'Old', completed: true }], [])

    graph.replace(
      [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B', completed: 'yes' as unknown as boolean },
        { id: 'c', label: 'C', completed: true },
      ],
      [{ id: 'ac', sourceNodeId: 'a', targetNodeId: 'c' }],
    )

    expect(isNodeCompleted(graph.nodes[0])).toBe(false)
    expect(isNodeCompleted(graph.nodes[1])).toBe(false)
    expect(isNodeCompleted(graph.nodes[2])).toBe(true)
  })

  it('round-trips exported task graphs with completion state, readiness, and undo/redo', () => {
    const source = new TaskGraph(
      [
        { id: 't1', label: 'Draft', completed: true },
        { id: 't2', label: 'Review', completed: false },
        { id: 't3', label: 'Publish', completed: false },
      ],
      [
        { id: 'e1', sourceNodeId: 't1', targetNodeId: 't2' },
        { id: 'e2', sourceNodeId: 't2', targetNodeId: 't3' },
      ],
    )
    const exported = exportGraphJson(source)
    const parsed = parseGraphJson(exported)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) {
      return
    }

    const target = new TaskGraph([{ id: 'initial', label: 'Initial task', completed: false }], [])
    const history = new GraphHistory(target)

    history.record('Import graph', 'Previous graph restored.', () => {
      target.replace(parsed.data.nodes, parsed.data.edges)
    })

    expect(target.nodes.map((node) => node.label)).toEqual(['Draft', 'Review', 'Publish'])
    expect(isNodeCompleted(target.getNode('t1')!)).toBe(true)
    expect(isTaskReady(target, 't2')).toBe(true)
    expect(isTaskReady(target, 't3')).toBe(false)

    history.undo()
    expect(target.nodes.map((node) => node.id)).toEqual(['initial'])

    history.redo()
    expect(target.nodes.map((node) => node.id)).toEqual(['t1', 't2', 't3'])
    expect(isTaskReady(target, 't2')).toBe(true)
    expect(isTaskReady(target, 't3')).toBe(false)
  })
})

describe('createTaskModeOptions transformPastedNode', () => {
  it('clears completed state on copy while preserving it on cut', () => {
    const { transformPastedNode } = createTaskModeOptions()
    expect(transformPastedNode).toBeDefined()

    const copied: TaskNode = { id: 't1', label: 'Build', completed: true }
    transformPastedNode!(copied, 'copy')
    expect(copied.completed).toBe(false)

    const cut: TaskNode = { id: 't2', label: 'Deploy', completed: true }
    transformPastedNode!(cut, 'cut')
    expect(cut.completed).toBe(true)
  })
})

describe('task mode progress and unlock announcements', () => {
  it('formats completion counts and omits empty graphs', () => {
    expect(formatTaskProgress(new TaskGraph([], []))).toBe('')

    const graph = buildTaskGraph()
    expect(formatTaskProgress(graph)).toBe('0 / 4 complete')

    setCompleted(graph, 'a', true)
    expect(formatTaskProgress(graph)).toBe('1 / 4 complete')
  })

  it('announces newly unlocked tasks or full completion', () => {
    const graph = buildTaskGraph()
    const previouslyBlocked = new Set(['b', 'c', 'd'])

    setCompleted(graph, 'a', true)
    expect(formatTaskUnlockAnnouncement(graph, previouslyBlocked)).toBe('2 tasks unlocked.')

    const blockedD = new Set(['d'])
    setCompleted(graph, 'b', true)
    expect(formatTaskUnlockAnnouncement(graph, blockedD)).toBeUndefined()

    setCompleted(graph, 'c', true)
    expect(formatTaskUnlockAnnouncement(graph, blockedD)).toBe('"D" unlocked.')

    setCompleted(graph, 'd', true)
    expect(formatTaskUnlockAnnouncement(graph, new Set())).toBe('All 4 tasks complete!')
  })

  it('formats cascading uncheck announcements', () => {
    expect(formatTaskUncheckAnnouncement([])).toBeUndefined()
    expect(formatTaskUncheckAnnouncement([{ id: 'b', label: 'B', completed: false }])).toBe(
      'Also unchecked "B".',
    )
    expect(
      formatTaskUncheckAnnouncement([
        { id: 'b', label: 'B', completed: false },
        { id: 'c', label: 'C', completed: false },
        { id: 'd', label: 'D', completed: false },
      ]),
    ).toBe('Also unchecked 3 dependent tasks.')
  })
})

describe('cascading task uncheck', () => {
  function buildExtendedTaskGraph(): TaskGraph {
    return new TaskGraph(
      [
        { id: 'a', label: 'A', completed: true },
        { id: 'b', label: 'B', completed: true },
        { id: 'c', label: 'C', completed: true },
        { id: 'd', label: 'D', completed: true },
        { id: 'e', label: 'E', completed: true },
        { id: 'x', label: 'X', completed: true },
      ],
      [
        { id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' },
        { id: 'ac', sourceNodeId: 'a', targetNodeId: 'c' },
        { id: 'bd', sourceNodeId: 'b', targetNodeId: 'd' },
        { id: 'cd', sourceNodeId: 'c', targetNodeId: 'd' },
        { id: 'de', sourceNodeId: 'd', targetNodeId: 'e' },
      ],
    )
  }

  it('collects all transitive dependents without duplicates and returns empty for leaves or unknown tasks', () => {
    const graph = buildExtendedTaskGraph()

    expect(getDependentTaskIds(graph, 'a')).toEqual(['b', 'c', 'd', 'e'])
    expect(getDependentTaskIds(graph, 'b')).toEqual(['d', 'e'])
    expect(getDependentTaskIds(graph, 'e')).toEqual([])
    expect(getDependentTaskIds(graph, 'x')).toEqual([])
    expect(getDependentTaskIds(graph, 'missing')).toEqual([])
  })

  it('unchecks all direct and indirect dependents while preserving unrelated and predecessor tasks', () => {
    const graph = buildExtendedTaskGraph()

    const unchecked = setTaskCompletion(graph, 'a', false)

    expect(unchecked.map((node) => node.id)).toEqual(['b', 'c', 'd', 'e'])
    expect(isNodeCompleted(graph.getNode('a')!)).toBe(false)
    expect(isNodeCompleted(graph.getNode('b')!)).toBe(false)
    expect(isNodeCompleted(graph.getNode('c')!)).toBe(false)
    expect(isNodeCompleted(graph.getNode('d')!)).toBe(false)
    expect(isNodeCompleted(graph.getNode('e')!)).toBe(false)
    expect(isNodeCompleted(graph.getNode('x')!)).toBe(true)
  })

  it('leaves unaffected predecessor and sibling branches completed', () => {
    const graph = buildExtendedTaskGraph()

    const unchecked = setTaskCompletion(graph, 'b', false)

    expect(unchecked.map((node) => node.id)).toEqual(['d', 'e'])
    expect(isNodeCompleted(graph.getNode('a')!)).toBe(true)
    expect(isNodeCompleted(graph.getNode('b')!)).toBe(false)
    expect(isNodeCompleted(graph.getNode('c')!)).toBe(true)
    expect(isNodeCompleted(graph.getNode('d')!)).toBe(false)
    expect(isNodeCompleted(graph.getNode('e')!)).toBe(false)
  })

  it('still unchecks deeper completed descendants behind an incomplete intermediate task', () => {
    const graph = new TaskGraph(
      [
        { id: 'a', label: 'A', completed: true },
        { id: 'b', label: 'B', completed: false },
        { id: 'c', label: 'C', completed: true },
      ],
      [
        { id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' },
        { id: 'bc', sourceNodeId: 'b', targetNodeId: 'c' },
      ],
    )

    const unchecked = setTaskCompletion(graph, 'a', false)

    expect(unchecked.map((node) => node.id)).toEqual(['c'])
    expect(isNodeCompleted(graph.getNode('a')!)).toBe(false)
    expect(isNodeCompleted(graph.getNode('b')!)).toBe(false)
    expect(isNodeCompleted(graph.getNode('c')!)).toBe(false)
  })

  it('only marks the target task complete when checking and records atomic undo/redo', () => {
    const graph = buildExtendedTaskGraph()
    const history = new GraphHistory(graph)

    history.record('Toggle task completion', 'Completion restored.', () => {
      setTaskCompletion(graph, 'a', false)
    })
    expect(['a', 'b', 'c', 'd', 'e'].every((id) => !isNodeCompleted(graph.getNode(id)!))).toBe(true)

    history.undo()
    expect(['a', 'b', 'c', 'd', 'e'].every((id) => isNodeCompleted(graph.getNode(id)!))).toBe(true)

    history.redo()
    expect(['a', 'b', 'c', 'd', 'e'].every((id) => !isNodeCompleted(graph.getNode(id)!))).toBe(true)

    const onCheck = setTaskCompletion(graph, 'a', true)
    expect(onCheck).toEqual([])
    expect(isNodeCompleted(graph.getNode('a')!)).toBe(true)
    expect(isNodeCompleted(graph.getNode('b')!)).toBe(false)
    expect(isNodeCompleted(graph.getNode('c')!)).toBe(false)
    expect(isNodeCompleted(graph.getNode('d')!)).toBe(false)
    expect(isNodeCompleted(graph.getNode('e')!)).toBe(false)
  })
})
