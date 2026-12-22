import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  exportGraphJson,
  GraphHistory,
  parseGraphJson,
  type GraphNodeElement,
  type NodeDecorationContext,
} from 'elkgraph'
import {
  getDependentTaskIds,
  getNodeProgress,
  isNodeCompleted,
  isTaskReady,
  normalizeTaskProgress,
  setTaskCompletion,
  setTaskProgress,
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
  it('clears completed state and progress on copy while preserving and normalizing them on cut', () => {
    const { transformPastedNode } = createTaskModeOptions()
    expect(transformPastedNode).toBeDefined()

    const copied: TaskNode = { id: 't1', label: 'Build', completed: true, progress: 100 }
    transformPastedNode!(copied, 'copy')
    expect(copied.completed).toBe(false)
    expect(copied.progress).toBe(0)

    const partialCopy: TaskNode = { id: 't1b', label: 'Draft', completed: false, progress: 65 }
    transformPastedNode!(partialCopy, 'copy')
    expect(partialCopy.completed).toBe(false)
    expect(partialCopy.progress).toBe(0)

    const cutCompleted: TaskNode = { id: 't2', label: 'Deploy', completed: true, progress: 40 }
    transformPastedNode!(cutCompleted, 'cut')
    expect(cutCompleted.completed).toBe(true)
    expect(cutCompleted.progress).toBe(100)

    const cutPartial: TaskNode = { id: 't3', label: 'Review', completed: false, progress: 55.6 }
    transformPastedNode!(cutPartial, 'cut')
    expect(cutPartial.completed).toBe(false)
    expect(cutPartial.progress).toBe(56)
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
    expect(formatTaskUncheckAnnouncement([{ id: 'b', label: 'B', completed: false, progress: 0 }])).toBe(
      'Also unchecked "B".',
    )
    expect(
      formatTaskUncheckAnnouncement([
        { id: 'b', label: 'B', completed: false, progress: 0 },
        { id: 'c', label: 'C', completed: false, progress: 0 },
        { id: 'd', label: 'D', completed: false, progress: 0 },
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

describe('task progress model', () => {
  it('normalizes task progress according to completion state, clamping, rounding, and validity', () => {
    expect(normalizeTaskProgress(undefined, false)).toBe(0)
    expect(normalizeTaskProgress(undefined, true)).toBe(100)
    expect(normalizeTaskProgress(25, true)).toBe(100)
    expect(normalizeTaskProgress(-10, false)).toBe(0)
    expect(normalizeTaskProgress(100, false)).toBe(99)
    expect(normalizeTaskProgress(150, false)).toBe(99)
    expect(normalizeTaskProgress(49.6, false)).toBe(50)
    expect(normalizeTaskProgress(Number.NaN, false)).toBe(0)
    expect(normalizeTaskProgress(Number.POSITIVE_INFINITY, false)).toBe(0)
    expect(normalizeTaskProgress('50', false)).toBe(0)

    expect(getNodeProgress({ id: 'a', label: 'A', completed: false, progress: 42 } as TaskNode)).toBe(42)
    expect(getNodeProgress({ id: 'b', label: 'B', completed: true, progress: 10 } as TaskNode)).toBe(100)
    expect(getNodeProgress({ id: 'c', label: 'C' })).toBe(0)
  })

  it('normalizes progress across TaskGraph construction, addNode, replace, and JSON round-trip', () => {
    const graph = new TaskGraph(
      [
        { id: 't1', label: 'Draft' },
        { id: 't2', label: 'Review', completed: false, progress: 50.4 },
        { id: 't3', label: 'Publish', completed: true, progress: 20 },
      ],
      [
        { id: 'e1', sourceNodeId: 't1', targetNodeId: 't2' },
        { id: 'e2', sourceNodeId: 't2', targetNodeId: 't3' },
      ],
    )

    expect(graph.getNode('t1')!.progress).toBe(0)
    expect(graph.getNode('t2')!.progress).toBe(50)
    expect(graph.getNode('t3')!.progress).toBe(100)

    const added = graph.addNode()
    expect(added.progress).toBe(0)

    const exported = exportGraphJson(graph)
    const parsed = parseGraphJson(exported)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) {
      return
    }

    const restored = new TaskGraph([], [])
    restored.replace(parsed.data.nodes, parsed.data.edges)
    expect(restored.getNode('t1')!.progress).toBe(0)
    expect(restored.getNode('t2')!.progress).toBe(50)
    expect(restored.getNode('t3')!.progress).toBe(100)

    restored.replace(
      [
        { id: 'x1', label: 'X1', progress: -5 },
        { id: 'x2', label: 'X2', progress: 120 },
        { id: 'x3', label: 'X3', completed: true, progress: 0 },
      ],
      [],
    )
    expect(restored.getNode('x1')!.progress).toBe(0)
    expect(restored.getNode('x2')!.progress).toBe(99)
    expect(restored.getNode('x3')!.progress).toBe(100)
  })

  it('updates partial progress, completes ready tasks at 100%, caps blocked tasks at 99%, and handles missing nodes', () => {
    const graph = new TaskGraph(
      [
        { id: 'a', label: 'A', completed: false, progress: 0 },
        { id: 'b', label: 'B', completed: false, progress: 0 },
      ],
      [{ id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' }],
    )

    expect(setTaskProgress(graph, 'missing', 50)).toEqual({
      completedChanged: false,
      uncheckedDependents: [],
    })

    expect(setTaskProgress(graph, 'a', 49.7)).toEqual({
      completedChanged: false,
      uncheckedDependents: [],
    })
    expect(graph.getNode('a')!.progress).toBe(50)
    expect(isNodeCompleted(graph.getNode('a')!)).toBe(false)

    expect(setTaskProgress(graph, 'a', -10).completedChanged).toBe(false)
    expect(graph.getNode('a')!.progress).toBe(0)

    // Blocked dependent cannot complete at 100%.
    expect(setTaskProgress(graph, 'b', 100)).toEqual({
      completedChanged: false,
      uncheckedDependents: [],
    })
    expect(graph.getNode('b')!.progress).toBe(99)
    expect(isNodeCompleted(graph.getNode('b')!)).toBe(false)

    // Completing predecessor unlocks dependent and sets progress to 100.
    expect(setTaskProgress(graph, 'a', 100)).toEqual({
      completedChanged: true,
      uncheckedDependents: [],
    })
    expect(isNodeCompleted(graph.getNode('a')!)).toBe(true)
    expect(graph.getNode('a')!.progress).toBe(100)
    expect(isTaskReady(graph, 'b')).toBe(true)

    // Re-setting a completed task to 100 reports no completion change.
    expect(setTaskProgress(graph, 'a', 100)).toEqual({
      completedChanged: false,
      uncheckedDependents: [],
    })

    expect(setTaskProgress(graph, 'b', 100).completedChanged).toBe(true)
    expect(isNodeCompleted(graph.getNode('b')!)).toBe(true)

    // Lowering a completed task below 100 cascades uncheck and resets completed dependents to 0.
    const lowered = setTaskProgress(graph, 'a', 40)
    expect(lowered.completedChanged).toBe(true)
    expect(lowered.uncheckedDependents.map((node) => node.id)).toEqual(['b'])
    expect(isNodeCompleted(graph.getNode('a')!)).toBe(false)
    expect(graph.getNode('a')!.progress).toBe(40)
    expect(isNodeCompleted(graph.getNode('b')!)).toBe(false)
    expect(graph.getNode('b')!.progress).toBe(0)
  })

  it('syncs progress in setTaskCompletion while preserving partial progress on incomplete dependents', () => {
    const graph = new TaskGraph(
      [
        { id: 'a', label: 'A', completed: false, progress: 35 },
        { id: 'b', label: 'B', completed: false, progress: 60 },
        { id: 'c', label: 'C', completed: true, progress: 100 },
      ],
      [
        { id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' },
        { id: 'ac', sourceNodeId: 'a', targetNodeId: 'c' },
      ],
    )

    setTaskCompletion(graph, 'a', true)
    expect(graph.getNode('a')!.progress).toBe(100)

    const unchecked = setTaskCompletion(graph, 'a', false)
    expect(unchecked.map((node) => node.id)).toEqual(['c'])
    expect(graph.getNode('a')!.progress).toBe(0)
    expect(graph.getNode('b')!.progress).toBe(60)
    expect(graph.getNode('c')!.progress).toBe(0)
  })

  it('records partial progress and 100% completion cleanly with GraphHistory undo/redo', () => {
    const graph = new TaskGraph(
      [
        { id: 'a', label: 'A', completed: false, progress: 20 },
        { id: 'b', label: 'B', completed: false, progress: 0 },
      ],
      [{ id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' }],
    )
    const history = new GraphHistory(graph)

    history.record('Update task progress', 'Task progress restored.', () => {
      setTaskProgress(graph, 'a', 75)
    })
    expect(graph.getNode('a')!.progress).toBe(75)

    history.record('Complete task', 'Completion restored.', () => {
      setTaskProgress(graph, 'a', 100)
    })
    expect(isNodeCompleted(graph.getNode('a')!)).toBe(true)
    expect(graph.getNode('a')!.progress).toBe(100)
    expect(isTaskReady(graph, 'b')).toBe(true)

    history.undo()
    expect(isNodeCompleted(graph.getNode('a')!)).toBe(false)
    expect(graph.getNode('a')!.progress).toBe(75)
    expect(isTaskReady(graph, 'b')).toBe(false)

    history.undo()
    expect(graph.getNode('a')!.progress).toBe(20)

    history.redo()
    expect(graph.getNode('a')!.progress).toBe(75)

    history.redo()
    expect(isNodeCompleted(graph.getNode('a')!)).toBe(true)
    expect(graph.getNode('a')!.progress).toBe(100)
  })
})

describe('task mode progress labels, details, and slider decoration', () => {
  const domGlobals = globalThis as Record<string, unknown>
  const savedDocument = domGlobals.document

  afterEach(() => {
    if (savedDocument === undefined) {
      delete domGlobals.document
    } else {
      domGlobals.document = savedDocument
    }
  })

  class FakeClassList {
    private readonly values = new Set<string>()
    add(...names: string[]): void {
      names.forEach((name) => this.values.add(name))
    }
    toggle(name: string, force?: boolean): boolean {
      const next = force ?? !this.values.has(name)
      if (next) {
        this.values.add(name)
      } else {
        this.values.delete(name)
      }
      return next
    }
    contains(name: string): boolean {
      return this.values.has(name)
    }
  }

  class FakeStyle {
    private readonly props = new Map<string, string>()
    setProperty(name: string, value: string): void {
      this.props.set(name, value)
    }
    removeProperty(name: string): void {
      this.props.delete(name)
    }
    getPropertyValue(name: string): string {
      return this.props.get(name) ?? ''
    }
  }

  class FakeElement {
    id = ''
    className = ''
    slot = ''
    type = ''
    min = ''
    max = ''
    step = ''
    value = ''
    title = ''
    checked = false
    disabled = false
    hidden = false
    tabIndex = 0
    focused = false
    dataset: Record<string, string | undefined> = {}
    parentElement: FakeElement | null = null
    children: FakeElement[] = []
    classList = new FakeClassList()
    style = new FakeStyle()
    private readonly attrs = new Map<string, string>()
    private readonly listeners = new Map<string, Array<(event: unknown) => void>>()

    constructor(public readonly tagName: string, private readonly ownerDoc: { activeElement: unknown }) {}

    appendChild(child: FakeElement): FakeElement {
      child.parentElement = this
      this.children.push(child)
      return child
    }

    getAttribute(name: string): string | null {
      return this.attrs.get(name) ?? null
    }

    setAttribute(name: string, value: string): void {
      this.attrs.set(name, value)
    }

    removeAttribute(name: string): void {
      this.attrs.delete(name)
    }

    addEventListener(type: string, listener: (event: unknown) => void): void {
      const list = this.listeners.get(type) ?? []
      list.push(listener)
      this.listeners.set(type, list)
    }

    dispatchEvent(type: string, event: Record<string, unknown> = {}): void {
      for (const listener of this.listeners.get(type) ?? []) {
        listener(event)
      }
    }

    focus(): void {
      this.focused = true
      this.ownerDoc.activeElement = this
    }

    querySelector(selector: string): FakeElement | null {
      const parts = selector.split('>').map((part) => part.trim())
      if (parts.length === 3 && parts[0] === ':scope') {
        const parentClass = parts[1].replace(/^\./, '')
        const childClass = parts[2].replace(/^\./, '')
        const parent = this.children.find((child) => child.className.split(/\s+/).includes(parentClass))
        return parent?.children.find((child) => child.className.split(/\s+/).includes(childClass)) ?? null
      }
      return null
    }
  }

  function setupFakeDocument() {
    const fakeDoc = {
      activeElement: null as unknown,
      createElement: (tag: string) => new FakeElement(tag, fakeDoc),
    }
    domGlobals.document = fakeDoc
    return fakeDoc
  }

  it('includes partial progress in aria labels and details for active tasks only', () => {
    const graph = new TaskGraph(
      [
        { id: 'ready0', label: 'Start', completed: false, progress: 0 },
        { id: 'ready50', label: 'Draft', completed: false, progress: 50 },
        { id: 'done', label: 'Done', completed: true, progress: 100 },
        { id: 'blocked', label: 'Ship', completed: false, progress: 30 },
      ],
      [{ id: 'e1', sourceNodeId: 'ready50', targetNodeId: 'blocked' }],
    )
    const { getNodeAriaLabel, getNodeDetails } = createTaskModeOptions()

    expect(getNodeAriaLabel!(graph.getNode('ready0')!, graph)).toBe('Task: Start (ready)')
    expect(getNodeDetails!(graph.getNode('ready0')!, graph).subtitle).toBe('Ready to start')

    expect(getNodeAriaLabel!(graph.getNode('ready50')!, graph)).toBe('Task: Draft (50% complete)')
    expect(getNodeDetails!(graph.getNode('ready50')!, graph).subtitle).toBe('50% complete')

    expect(getNodeAriaLabel!(graph.getNode('done')!, graph)).toBe('Task: Done (complete)')
    expect(getNodeDetails!(graph.getNode('done')!, graph).subtitle).toBe('Complete')

    expect(getNodeAriaLabel!(graph.getNode('blocked')!, graph)).toBe('Task: Ship (waiting for predecessors)')
    expect(getNodeDetails!(graph.getNode('blocked')!, graph).subtitle).toBe('Waiting for predecessors')
  })

  it('shows the slider on active tasks, hides it on completed and blocked tasks, and handles input/change lifecycle', () => {
    const fakeDoc = setupFakeDocument()
    const graph = new TaskGraph(
      [
        { id: 'a', label: 'Write spec', completed: false, progress: 50 },
        { id: 'b', label: 'Build app', completed: false, progress: 25 },
        { id: 'c', label: 'Plan project', completed: true, progress: 100 },
      ],
      [{ id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' }],
    )
    const { decorateNode } = createTaskModeOptions()
    const elements = new Map<string, FakeElement>()
    const recordHistory = vi.fn((_label: string, _message: string, mutate: () => void) => mutate())
    const setStatus = vi.fn()
    const refreshNodes = vi.fn(() => {
      for (const [id, el] of elements) {
        decorateNode!(el as unknown as GraphNodeElement, graph.getNode(id)!, context)
      }
    })
    const context: NodeDecorationContext<TaskNode> = {
      graph,
      recordHistory,
      refreshNodes,
      setStatus,
    }

    for (const node of graph.nodes) {
      const el = fakeDoc.createElement('graph-node')
      el.id = node.id
      elements.set(node.id, el)
    }
    refreshNodes()

    const activeEl = elements.get('a')!
    const activeSlider = activeEl.querySelector(':scope > .task-progress-control > .task-progress-slider')!
    expect(activeSlider.parentElement!.hidden).toBe(false)
    expect(activeSlider.disabled).toBe(false)
    expect(activeSlider.tabIndex).toBe(0)
    expect(activeSlider.value).toBe('50')
    expect(activeSlider.getAttribute('aria-label')).toBe('Progress for "Write spec"')
    expect(activeSlider.getAttribute('aria-valuetext')).toBe('50% complete')
    expect(activeSlider.title).toBe('50% complete')
    expect(activeEl.style.getPropertyValue('--task-progress')).toBe('50%')

    const blockedEl = elements.get('b')!
    const blockedSlider = blockedEl.querySelector(':scope > .task-progress-control > .task-progress-slider')!
    expect(blockedSlider.parentElement!.hidden).toBe(true)
    expect(blockedSlider.disabled).toBe(true)
    expect(blockedSlider.tabIndex).toBe(-1)
    expect(blockedEl.style.getPropertyValue('--task-progress')).toBe('')
    expect(blockedSlider.getAttribute('aria-valuetext')).toBeNull()
    expect(blockedSlider.title).toBe('')

    const doneEl = elements.get('c')!
    const doneSlider = doneEl.querySelector(':scope > .task-progress-control > .task-progress-slider')!
    expect(doneSlider.parentElement!.hidden).toBe(true)
    expect(doneSlider.disabled).toBe(true)
    expect(doneSlider.tabIndex).toBe(-1)
    expect(doneSlider.value).toBe('100')
    expect(doneEl.style.getPropertyValue('--task-progress')).toBe('')

    // Live input previews visuals without mutating model or recording history.
    recordHistory.mockClear()
    setStatus.mockClear()
    activeSlider.value = '75'
    activeSlider.dispatchEvent('input')
    expect(activeEl.style.getPropertyValue('--task-progress')).toBe('75%')
    expect(activeSlider.getAttribute('aria-valuetext')).toBe('75% complete')
    expect(graph.getNode('a')!.progress).toBe(50)
    expect(recordHistory).not.toHaveBeenCalled()

    // No-op change back to original value skips recording history.
    activeSlider.value = '50'
    activeSlider.dispatchEvent('change')
    expect(activeEl.style.getPropertyValue('--task-progress')).toBe('50%')
    expect(recordHistory).not.toHaveBeenCalled()

    // Committing a partial progress change records history and posts status.
    activeSlider.value = '75'
    activeSlider.dispatchEvent('change')
    expect(recordHistory).toHaveBeenCalledTimes(1)
    expect(recordHistory.mock.calls[0][0]).toBe('Update task progress')
    expect(graph.getNode('a')!.progress).toBe(75)
    expect(setStatus).toHaveBeenCalledWith('"Write spec" 75% complete.', { transient: true })

    // Releasing at 100% completes the task, unlocks dependents, moves focus to checkbox, and hides slider.
    recordHistory.mockClear()
    setStatus.mockClear()
    activeSlider.focus()
    activeSlider.value = '100'
    activeSlider.dispatchEvent('change')
    expect(recordHistory).toHaveBeenCalledTimes(1)
    expect(recordHistory.mock.calls[0][0]).toBe('Complete task')
    expect(isNodeCompleted(graph.getNode('a')!)).toBe(true)
    expect(activeSlider.parentElement!.hidden).toBe(true)
    expect(activeSlider.disabled).toBe(true)
    expect(activeEl.style.getPropertyValue('--task-progress')).toBe('')
    const activeCheckbox = activeEl.querySelector(':scope > .task-checkbox-hit > .task-checkbox')!
    expect(activeCheckbox.focused).toBe(true)
    expect(setStatus).toHaveBeenCalledWith('"Build app" unlocked.', { transient: true })
    expect(blockedSlider.parentElement!.hidden).toBe(false)
    expect(blockedSlider.disabled).toBe(false)
    expect(blockedEl.style.getPropertyValue('--task-progress')).toBe('25%')
  })
})
