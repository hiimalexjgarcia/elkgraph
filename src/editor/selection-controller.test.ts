import { describe, expect, it, vi } from 'vitest'
import { Graph } from '../graph/graph'
import { GraphHistory } from '../graph/graph-history'
import type { GraphCanvas } from '../canvas/graph-canvas'
import { GraphSelectionController, type GraphSelectionButtons } from './selection-controller'

function createHarness(
  graph: Graph,
  options: {
    itemLabel?: string
    coarsePointer?: boolean
    isTouchMode?: () => boolean
    includeInsertButton?: boolean
    omitEditDeleteButtons?: boolean
    onBeforeEnterConnectMode?: () => void
    onModeChange?: () => void
  } = {},
) {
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
    multiSelect: { disabled: false, title: '', setAttribute: () => {}, classList: { toggle: () => false } },
    edit: options.omitEditDeleteButtons ? null : { disabled: false },
    delete: options.omitEditDeleteButtons ? null : { disabled: false, title: '', setAttribute: () => {} },
    insert: options.includeInsertButton === false ? null : { disabled: false },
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
    coarsePointer: options.coarsePointer,
    isTouchMode: options.isTouchMode,
    onBeforeEnterConnectMode: options.onBeforeEnterConnectMode,
    onModeChange: options.onModeChange,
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
    expect(buttons.edit?.disabled).toBe(true)

    controller.editSelection()
    expect(onStatus).toHaveBeenLastCalledWith('Select a single node to edit its label.')

    controller.toggleConnectMode()
    expect(onStatus).toHaveBeenLastCalledWith('Select a single node to connect.', { transient: true })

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

  it('inserts a new node onto an edge and honors itemLabel even without a toolbar insert button', () => {
    const graph = new Graph(
      [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
      ],
      [{ id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' }],
    )
    const { controller, history, onStatus } = createHarness(graph, {
      itemLabel: 'task',
      includeInsertButton: false,
    })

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

  it('tracks connect mode lifecycle, pointer-specific hints, and empty-graph connect button disabling', () => {
    const graph = new Graph([{ id: 'a', label: 'A' }], [])
    const onBeforeEnterConnectMode = vi.fn()
    const desktop = createHarness(graph, {
      itemLabel: 'task',
      coarsePointer: false,
      onBeforeEnterConnectMode,
    })

    desktop.controller.selectNode('a')
    expect(desktop.buttons.connect.disabled).toBe(false)

    desktop.controller.toggleConnectMode()
    expect(onBeforeEnterConnectMode).toHaveBeenCalledTimes(1)
    expect(desktop.controller.isConnectMode).toBe(true)
    expect(desktop.onStatus).toHaveBeenLastCalledWith(
      'Click a target task or empty area. Press Esc to cancel.',
    )

    expect(desktop.controller.cancelConnectMode()).toBe(true)
    expect(desktop.controller.isConnectMode).toBe(false)
    expect(desktop.onStatus).toHaveBeenLastCalledWith('Connect mode canceled.', { transient: true })
    expect(desktop.controller.cancelConnectMode()).toBe(false)

    desktop.controller.deleteSelection()
    expect(graph.nodes).toHaveLength(0)
    expect(desktop.buttons.connect.disabled).toBe(true)

    const touch = createHarness(new Graph([{ id: 'x', label: 'X' }], []), {
      itemLabel: 'task',
      coarsePointer: true,
    })
    touch.controller.selectNode('x')
    touch.controller.toggleConnectMode()
    expect(touch.onStatus).toHaveBeenLastCalledWith('Tap a target task or empty area.')
  })

  it('allows entering connect mode with no selection and supports multi-select mode without Shift', () => {
    const graph = new Graph(
      [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
      ],
      [],
    )
    let isTouch = true
    const onModeChange = vi.fn()
    const { controller, onStatus } = createHarness(graph, {
      itemLabel: 'task',
      isTouchMode: () => isTouch,
      omitEditDeleteButtons: true,
      onModeChange,
    })

    // Enter connect mode with nothing selected -> picks source first
    controller.toggleConnectMode()
    expect(controller.isConnectMode).toBe(true)
    expect(onStatus).toHaveBeenLastCalledWith('Tap a source task to begin connecting.')

    // Entering multi-select mode exits connect mode cleanly
    controller.toggleMultiSelectMode()
    expect(controller.isConnectMode).toBe(false)
    expect(controller.isMultiSelectMode).toBe(true)
    expect(onStatus).toHaveBeenLastCalledWith('Multi-select on. Tap tasks to toggle selection.')
    expect(onModeChange).toHaveBeenCalled()

    // Plain clicks toggle nodes in multi-select mode
    const fakeEvent = { shiftKey: false, composedPath: () => [] } as unknown as MouseEvent
    controller.handleCanvasClick(fakeEvent, { id: 'a' } as HTMLElementTagNameMap['graph-node'])
    controller.handleCanvasClick(fakeEvent, { id: 'b' } as HTMLElementTagNameMap['graph-node'])
    expect(controller.selectedNodeIds).toEqual(['a', 'b'])

    // Clicking empty space preserves selection in multi-select mode
    controller.handleCanvasClick(fakeEvent)
    expect(controller.selectedNodeIds).toEqual(['a', 'b'])

    // Dynamic touch -> pointer switch updates prompt wording immediately
    isTouch = false
    controller.cancelMultiSelectMode()
    controller.toggleMultiSelectMode()
    expect(onStatus).toHaveBeenLastCalledWith('Multi-select on. Click tasks to toggle selection. Press Esc to exit.')
  })
})
