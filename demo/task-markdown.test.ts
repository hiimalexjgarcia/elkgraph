import { describe, expect, it } from 'vitest'
import { sampleGraph } from './fixtures/sample-graph'
import { setTaskCompletion, setTaskProgress, TaskGraph } from './task-graph'
import { buildTaskMarkdownItems, formatTaskGraphMarkdown, sortTasksTopologically } from './task-markdown'

describe('sortTasksTopologically', () => {
  it('returns an empty array for an empty graph', () => {
    const graph = new TaskGraph([], [])

    expect(sortTasksTopologically(graph)).toEqual([])
  })

  it('returns a single task as-is', () => {
    const graph = new TaskGraph([{ id: 't1', label: 'Only task', completed: false }], [])

    expect(sortTasksTopologically(graph).map((node) => node.id)).toEqual(['t1'])
  })

  it('orders a reversed chain from prerequisite to dependent', () => {
    const graph = new TaskGraph(
      [
        { id: 'c', label: 'C', completed: false },
        { id: 'b', label: 'B', completed: false },
        { id: 'a', label: 'A', completed: false },
      ],
      [
        { id: 'bc', sourceNodeId: 'b', targetNodeId: 'c' },
        { id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' },
      ],
    )

    expect(sortTasksTopologically(graph).map((node) => node.id)).toEqual(['a', 'b', 'c'])
  })

  it('preserves graph.nodes order for ties within a diamond regardless of edge order', () => {
    const graph = new TaskGraph(
      [
        { id: 'd', label: 'D' },
        { id: 'b', label: 'B' },
        { id: 'c', label: 'C' },
        { id: 'a', label: 'A' },
      ],
      [
        { id: 'cd', sourceNodeId: 'c', targetNodeId: 'd' },
        { id: 'ac', sourceNodeId: 'a', targetNodeId: 'c' },
        { id: 'bd', sourceNodeId: 'b', targetNodeId: 'd' },
        { id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' },
      ],
    )

    expect(sortTasksTopologically(graph).map((node) => node.id)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('orders sampleGraph topologically', () => {
    expect(sortTasksTopologically(sampleGraph).map((node) => node.label)).toEqual([
      'Plan project',
      'Write spec',
      'Design UI',
      'Set up CI',
      'Build app',
      'Ship release',
    ])
  })

  it('handles redundant transitive edges cleanly', () => {
    const graph = new TaskGraph(
      [
        { id: 'c', label: 'C' },
        { id: 'b', label: 'B' },
        { id: 'a', label: 'A' },
      ],
      [
        { id: 'ac', sourceNodeId: 'a', targetNodeId: 'c' },
        { id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' },
        { id: 'bc', sourceNodeId: 'b', targetNodeId: 'c' },
      ],
    )

    expect(sortTasksTopologically(graph).map((node) => node.id)).toEqual(['a', 'b', 'c'])
  })

  it('orders disconnected components and isolated tasks in valid topological order', () => {
    const graph = new TaskGraph(
      [
        { id: 'b2', label: 'B2' },
        { id: 'iso', label: 'Isolated' },
        { id: 'a2', label: 'A2' },
        { id: 'a1', label: 'A1' },
        { id: 'b1', label: 'B1' },
      ],
      [
        { id: 'e1', sourceNodeId: 'a1', targetNodeId: 'b1' },
        { id: 'e2', sourceNodeId: 'a2', targetNodeId: 'b2' },
      ],
    )

    const orderedIds = sortTasksTopologically(graph).map((node) => node.id)
    expect(orderedIds).toHaveLength(5)
    expect(new Set(orderedIds)).toEqual(new Set(['a1', 'b1', 'a2', 'b2', 'iso']))
    expect(orderedIds.indexOf('a1')).toBeLessThan(orderedIds.indexOf('b1'))
    expect(orderedIds.indexOf('a2')).toBeLessThan(orderedIds.indexOf('b2'))
  })

  it('terminates and preserves every node once when given a cyclic graph-like input', () => {
    const graph = new TaskGraph(
      [
        { id: 'root', label: 'Root' },
        { id: 'x', label: 'X' },
        { id: 'y', label: 'Y' },
      ],
      [
        { id: 'rx', sourceNodeId: 'root', targetNodeId: 'x' },
        { id: 'xy', sourceNodeId: 'x', targetNodeId: 'y' },
        { id: 'yx', sourceNodeId: 'y', targetNodeId: 'x' },
      ],
    )

    const ordered = sortTasksTopologically(graph)
    expect(ordered.map((node) => node.id)).toEqual(['root', 'x', 'y'])
  })
})

describe('formatTaskGraphMarkdown', () => {
  it('formats sampleGraph as topologically ordered GitHub-Flavored Markdown', () => {
    expect(formatTaskGraphMarkdown(sampleGraph)).toBe([
      '# Task graph',
      '',
      '- [x] Plan project',
      '- [ ] Write spec *(depends on: Plan project)*',
      '- [ ] Design UI *(depends on: Plan project)*',
      '- [ ] Set up CI *(depends on: Plan project)*',
      '- [ ] Build app *(depends on: Write spec, Design UI)*',
      '- [ ] Ship release *(depends on: Set up CI, Build app)*',
    ].join('\n'))
  })

  it('renders an empty-state message when the graph has no tasks', () => {
    const graph = new TaskGraph([], [])

    expect(formatTaskGraphMarkdown(graph)).toBe('# Task graph\n\n_No tasks yet._')
  })

  it('uses a custom title when provided', () => {
    const graph = new TaskGraph([{ id: 't1', label: 'Kickoff', completed: true }], [])

    expect(formatTaskGraphMarkdown(graph, { title: 'Release plan' })).toBe(
      '# Release plan\n\n- [x] Kickoff',
    )
  })

  it('reflects toggled task completion state', () => {
    const graph = new TaskGraph(
      [
        { id: 't1', label: 'Draft', completed: true },
        { id: 't2', label: 'Review', completed: false },
      ],
      [{ id: 'e1', sourceNodeId: 't1', targetNodeId: 't2' }],
    )

    setTaskCompletion(graph, 't1', false)
    setTaskCompletion(graph, 't2', true)

    expect(formatTaskGraphMarkdown(graph)).toBe([
      '# Task graph',
      '',
      '- [ ] Draft',
      '- [x] Review *(depends on: Draft)*',
    ].join('\n'))
  })

  it('includes completion percentage for partially completed active tasks only', () => {
    const graph = new TaskGraph(
      [
        { id: 'done', label: 'Plan', completed: true, progress: 100 },
        { id: 'active0', label: 'Unstarted', completed: false, progress: 0 },
        { id: 'active50', label: 'Write spec', completed: false, progress: 50 },
        { id: 'solo', label: 'Standalone', completed: false, progress: 35 },
        { id: 'blocked', label: 'Build app', completed: false, progress: 40 },
      ],
      [
        { id: 'e1', sourceNodeId: 'done', targetNodeId: 'active50' },
        { id: 'e2', sourceNodeId: 'active50', targetNodeId: 'blocked' },
      ],
    )

    expect(buildTaskMarkdownItems(graph).map((item) => ({ id: item.id, progress: item.progress }))).toEqual([
      { id: 'done', progress: 100 },
      { id: 'active0', progress: 0 },
      { id: 'solo', progress: 35 },
      { id: 'active50', progress: 50 },
      { id: 'blocked', progress: 0 },
    ])

    expect(formatTaskGraphMarkdown(graph)).toBe([
      '# Task graph',
      '',
      '- [x] Plan',
      '- [ ] Unstarted',
      '- [ ] Standalone (35% complete)',
      '- [ ] Write spec (50% complete) *(depends on: Plan)*',
      '- [ ] Build app *(depends on: Write spec)*',
    ].join('\n'))
  })

  it('updates markdown percentage across setTaskProgress transitions and reveals unlocked dependent progress', () => {
    const graph = new TaskGraph(
      [
        { id: 'a', label: 'Write spec', completed: false, progress: 0 },
        { id: 'b', label: 'Build app', completed: false, progress: 25 },
      ],
      [{ id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' }],
    )

    expect(formatTaskGraphMarkdown(graph)).toBe([
      '# Task graph',
      '',
      '- [ ] Write spec',
      '- [ ] Build app *(depends on: Write spec)*',
    ].join('\n'))

    setTaskProgress(graph, 'a', 50)
    expect(formatTaskGraphMarkdown(graph)).toBe([
      '# Task graph',
      '',
      '- [ ] Write spec (50% complete)',
      '- [ ] Build app *(depends on: Write spec)*',
    ].join('\n'))

    setTaskProgress(graph, 'a', 100)
    expect(formatTaskGraphMarkdown(graph)).toBe([
      '# Task graph',
      '',
      '- [x] Write spec',
      '- [ ] Build app (25% complete) *(depends on: Write spec)*',
    ].join('\n'))
  })

  it('collapses multiline/padded labels and falls back to task id for blank labels', () => {
    const graph = new TaskGraph(
      [
        { id: 'task-1', label: '  Prepare\n  environment  ', completed: false },
        { id: 'task-2', label: '   \n\t  ', completed: false },
      ],
      [{ id: 'e1', sourceNodeId: 'task-1', targetNodeId: 'task-2' }],
    )

    expect(formatTaskGraphMarkdown(graph)).toBe([
      '# Task graph',
      '',
      '- [ ] Prepare environment',
      '- [ ] task-2 *(depends on: Prepare environment)*',
    ].join('\n'))
  })

  it('escapes backslashes and asterisks in dependency labels', () => {
    const graph = new TaskGraph(
      [
        { id: 't1', label: 'Build *core* \\ v1', completed: true },
        { id: 't2', label: 'Verify', completed: false },
      ],
      [{ id: 'e1', sourceNodeId: 't1', targetNodeId: 't2' }],
    )

    expect(formatTaskGraphMarkdown(graph)).toBe([
      '# Task graph',
      '',
      '- [x] Build *core* \\ v1',
      '- [ ] Verify *(depends on: Build \\*core\\* \\\\ v1)*',
    ].join('\n'))
  })

  it('omits dependency annotations for isolated tasks', () => {
    const graph = new TaskGraph(
      [
        { id: 't1', label: 'Standalone A', completed: false },
        { id: 't2', label: 'Standalone B', completed: true },
      ],
      [],
    )

    expect(formatTaskGraphMarkdown(graph)).toBe([
      '# Task graph',
      '',
      '- [ ] Standalone A',
      '- [x] Standalone B',
    ].join('\n'))
  })

  it('orders every source task strictly before its target in a complex multi-branch DAG', () => {
    const graph = new TaskGraph(
      [
        { id: 'deploy', label: 'Deploy prod' },
        { id: 'e2e', label: 'Run E2E tests' },
        { id: 'api', label: 'Build API' },
        { id: 'ui', label: 'Build UI' },
        { id: 'schema', label: 'Define schema' },
        { id: 'auth', label: 'Implement auth' },
        { id: 'docs', label: 'Write docs' },
      ],
      [
        { id: 'e1', sourceNodeId: 'schema', targetNodeId: 'api' },
        { id: 'e2', sourceNodeId: 'schema', targetNodeId: 'auth' },
        { id: 'e3', sourceNodeId: 'auth', targetNodeId: 'api' },
        { id: 'e4', sourceNodeId: 'api', targetNodeId: 'ui' },
        { id: 'e5', sourceNodeId: 'api', targetNodeId: 'e2e' },
        { id: 'e6', sourceNodeId: 'ui', targetNodeId: 'e2e' },
        { id: 'e7', sourceNodeId: 'e2e', targetNodeId: 'deploy' },
        { id: 'e8', sourceNodeId: 'docs', targetNodeId: 'deploy' },
      ],
    )

    const markdown = formatTaskGraphMarkdown(graph)
    const taskLines = markdown
      .split('\n')
      .filter((line) => line.startsWith('- ['))

    expect(taskLines).toHaveLength(graph.nodes.length)

    for (const edge of graph.edges) {
      const sourceLabel = graph.getNode(edge.sourceNodeId)!.label
      const targetLabel = graph.getNode(edge.targetNodeId)!.label
      const sourceLineIndex = taskLines.findIndex((line) => line.startsWith(`- [ ] ${sourceLabel}`))
      const targetLineIndex = taskLines.findIndex((line) => line.startsWith(`- [ ] ${targetLabel}`))

      expect(sourceLineIndex).toBeGreaterThanOrEqual(0)
      expect(targetLineIndex).toBeGreaterThanOrEqual(0)
      expect(sourceLineIndex).toBeLessThan(targetLineIndex)
    }
  })
})
