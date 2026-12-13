import { describe, expect, it, vi } from 'vitest'
import { Graph } from '../graph/graph'
import { GraphHistory } from '../graph/graph-history'
import type { GraphCanvas } from '../canvas/graph-canvas'
import { GraphSelectionController, type GraphSelectionButtons } from './selection-controller'

function createHarness(graph: Graph, options: { itemLabel?: string } = {}) {
  const container = {
    querySelectorAll: () => [],
    classList: { toggle: () => false },
  } as unknown as HTMLDivElement

  const render = vi.fn(async () => {})
  const canvas = {
    render,
    getNodeElement: () => undefined,
  } as unknown as GraphCanvas

  const buttons = {
    connect: { disabled: false, title: '', setAttribute: () => {}, classList: { toggle: () => false } },
    edit: { disabled: false },
    delete: { disabled: false, title: '', setAttribute: () => {} },
    insert: { disabled: false },
  } as unknown as GraphSelectionButtons

  const history = new GraphHistory(graph)
  const onStatus = vi.fn()

  const controller = new GraphSelectionController({
    container,
    graph,
    canvas,
    buttons,
    history,
    itemLabel: options.itemLabel,
    onStatus,
  })

  return {
    controller,
    buttons,
    history,
    render,
    onStatus,
  }
}

describe('GraphSelectionController', () => {
  it('supports multi-node selection, selectAllNodes, and atomic multi-delete with undo', () => {
    const graph = new Graph(
      [
        { id: 'a', label: 'A', position: { x: 10, y: 10 } },
        { id: 'b', label: 'B', position: { x: 10, y: 80 } },
        { id: 'c', label: 'C', position: { x: 10, y: 160 } },
      ],
      [
        { id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' },
        { id: 'bc', sourceNodeId: 'b', targetNodeId: 'c' },
      ],
    )
    const { controller, buttons, history, onStatus } = createHarness(graph)

    controller.selectNode('a')
    controller.toggleNodeSelection('b')
    expect(controller.selectedNodeIds).toEqual(['a', 'b'])
    expect(controller.selectedNodeId).toBeUndefined()
    expect(buttons.edit.disabled).toBe(true)

    controller.editSelection()
    expect(onStatus).toHaveBeenLastCalledWith('Select a single node to edit its label.')

    controller.toggleConnectMode()
    expect(onStatus).toHaveBeenLastCalledWith('Select a single node to connect.')

    expect(controller.selectAllNodes()).toBe(true)
    expect(controller.selectedNodeIds).toHaveLength(3)

    controller.selectNodes(['a', 'b'])
    controller.deleteSelection()
    expect(graph.nodes).toHaveLength(1)
    expect(graph.nodes[0].id).toBe('c')
    expect(history.undoLabel).toBe('Delete 2 nodes')

    history.undo()
    expect(graph.nodes).toHaveLength(3)
    expect(graph.edges).toHaveLength(2)
  })

  it('inserts a new node onto an edge and honors itemLabel', () => {
    const graph = new Graph(
      [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
      ],
      [{ id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' }],
    )
    const { controller, history, onStatus } = createHarness(graph, { itemLabel: 'task' })

    controller.selectEdge('ab')
    controller.insertSelectedEdge()

    expect(graph.nodes).toHaveLength(3)
    expect(graph.edges).toHaveLength(2)
    expect(history.undoLabel).toBe('Insert task on edge')
    expect(onStatus).toHaveBeenLastCalledWith('Task inserted on edge.', { transient: true })

    history.undo()
    expect(graph.nodes).toHaveLength(2)
    expect(graph.edges.map((e) => e.id)).toEqual(['ab'])
  })

  it('deletes a selected edge and supports undo', () => {
    const graph = new Graph(
      [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
      ],
      [{ id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' }],
    )
    const { controller, history, onStatus } = createHarness(graph)

    controller.selectEdge('ab')
    controller.deleteSelection()

    expect(graph.edges).toHaveLength(0)
    expect(controller.selectionType).toBeUndefined()
    expect(history.undoLabel).toBe('Delete edge')
    expect(onStatus).toHaveBeenLastCalledWith('Edge deleted.')

    history.undo()
    expect(graph.edges.map((e) => e.id)).toEqual(['ab'])
  })
})
