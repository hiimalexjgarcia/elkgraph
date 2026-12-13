import { describe, expect, it } from 'vitest'
import { Graph } from '../graph/graph'
import { GraphHistory } from './graph-history'

function createGraph(): Graph {
  return new Graph(
    [
      { id: 'a', label: 'A' },
      { id: 'b', label: 'B' },
    ],
    [{ id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' }],
  )
}

describe('GraphHistory', () => {
  it('undoes and redoes a recorded mutation', () => {
    const graph = createGraph()
    const history = new GraphHistory(graph)

    history.record('Delete node', 'Node restored.', () => graph.removeNode('b'))

    expect(graph.nodes.map(({ id }) => id)).toEqual(['a'])
    expect(history.canUndo).toBe(true)
    expect(history.undoLabel).toBe('Delete node')

    history.undo()
    expect(graph.nodes.map(({ id }) => id)).toEqual(['a', 'b'])
    expect(graph.edges.map(({ id }) => id)).toEqual(['ab'])
    expect(history.canUndo).toBe(false)
    expect(history.canRedo).toBe(true)

    history.redo()
    expect(graph.nodes.map(({ id }) => id)).toEqual(['a'])
    expect(history.canUndo).toBe(true)
    expect(history.canRedo).toBe(false)
  })

  it('clears the redo branch when a new action is recorded', () => {
    const graph = createGraph()
    const history = new GraphHistory(graph)

    history.record('Delete node', 'Node restored.', () => graph.removeNode('b'))
    history.undo()
    expect(history.canRedo).toBe(true)

    history.record('Add node', 'Added node removed.', () => {
      graph.addNode()
    })

    expect(history.canRedo).toBe(false)
  })

  it('preserves extra node properties in snapshots', () => {
    const graph = createGraph()
    ;(graph.nodes[0] as { completed?: boolean }).completed = true
    const history = new GraphHistory(graph)

    history.record('Toggle task completion', 'Completion restored.', () => {
      ;(graph.nodes[0] as { completed?: boolean }).completed = false
    })
    history.undo()

    expect((graph.nodes[0] as { completed?: boolean }).completed).toBe(true)
  })

  it('restores snapshots without replacing the graph arrays', () => {
    const graph = createGraph()
    const nodes = graph.nodes
    const edges = graph.edges
    const history = new GraphHistory(graph)

    history.record('Delete node', 'Node restored.', () => graph.removeNode('b'))
    history.undo()

    expect(graph.nodes).toBe(nodes)
    expect(graph.edges).toBe(edges)
  })

  it('keeps at most 50 undo entries', () => {
    const graph = createGraph()
    const history = new GraphHistory(graph)

    for (let index = 0; index < 55; index += 1) {
      history.record('Add node', 'Added node removed.', () => {
        graph.addNode()
      })
    }

    let undone = 0
    while (history.canUndo) {
      history.undo()
      undone += 1
    }

    expect(undone).toBe(50)
    expect(graph.nodes).toHaveLength(7)
  })

  it('does not record an entry when the mutation throws', () => {
    const graph = createGraph()
    const history = new GraphHistory(graph)

    expect(() => history.record('Delete node', 'Node restored.', () => {
      graph.removeNode('missing')
    })).toThrow()

    expect(history.canUndo).toBe(false)
  })

  it('notifies subscribers on record, undo, redo and clear', () => {
    const graph = createGraph()
    const history = new GraphHistory(graph)
    let notifications = 0
    history.subscribe(() => {
      notifications += 1
    })

    history.record('Delete node', 'Node restored.', () => graph.removeNode('b'))
    history.undo()
    history.redo()
    history.clear()

    expect(notifications).toBe(4)
  })

  it('commit adds a pre-captured snapshot', () => {
    const graph = createGraph()
    const history = new GraphHistory(graph)
    const before = history.capture()

    graph.removeNode('b')
    history.commit('Delete node', 'Node restored.', before)

    expect(history.canUndo).toBe(true)
    history.undo()
    expect(graph.nodes.map(({ id }) => id)).toEqual(['a', 'b'])
  })

  it('tracks undoCount, redoCount, and cut metadata across undo and redo', () => {
    const graph = createGraph()
    const history = new GraphHistory(graph)
    expect(history.undoCount).toBe(0)
    expect(history.redoCount).toBe(0)

    history.record('Cut node', 'Node "B" restored.', () => graph.removeNode('b'), { cut: true })
    expect(history.undoCount).toBe(1)
    expect(history.redoCount).toBe(0)

    const undone = history.undo()
    expect(undone?.cut).toBe(true)
    expect(history.undoCount).toBe(0)
    expect(history.redoCount).toBe(1)

    const redone = history.redo()
    expect(redone?.cut).toBe(true)
    expect(history.undoCount).toBe(1)
    expect(history.redoCount).toBe(0)
  })
})
