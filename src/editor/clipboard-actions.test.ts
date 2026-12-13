import { afterEach, describe, expect, it, vi } from 'vitest'
import { Graph, type GraphNode } from '../graph/graph'
import { GraphHistory } from '../graph/graph-history'
import type { GraphCanvas } from '../canvas/graph-canvas'
import { GraphClipboard, type ClipboardFragmentKind } from './clipboard'
import { GraphClipboardActions } from './clipboard-actions'
import { resolveEditorLabels } from './editor-labels'
import { GraphSelectionController, type GraphSelectionButtons } from './selection-controller'

function createHarness(
  graph: Graph,
  options: {
    itemLabel?: string
    transformPastedNode?: (node: GraphNode, kind: ClipboardFragmentKind) => void
  } = {},
) {
  const container = {
    querySelectorAll: () => [],
    classList: { toggle: () => false },
  } as unknown as HTMLDivElement

  const render = vi.fn(async () => {})
  const revealNode = vi.fn()
  const revealNodes = vi.fn()
  const highlightNodes = vi.fn()
  const canvas = {
    render,
    revealNode,
    revealNodes,
    highlightNodes,
    getNodeElement: () => undefined,
  } as unknown as GraphCanvas

  const buttons = {
    connect: { disabled: false, title: '', setAttribute: () => {}, classList: { toggle: () => false } },
    edit: { disabled: false },
    delete: { disabled: false, title: '', setAttribute: () => {} },
    insert: { disabled: false },
  } as unknown as GraphSelectionButtons

  const history = new GraphHistory(graph)
  const clipboard = new GraphClipboard(() => Promise.resolve())
  const onStatus = vi.fn()
  const labels = resolveEditorLabels({ item: options.itemLabel })

  const selection = new GraphSelectionController({
    container,
    graph,
    canvas,
    buttons,
    history,
    labels,
    onStatus,
  })

  const clipboardActions = new GraphClipboardActions({
    graph,
    canvas,
    history,
    clipboard,
    labels,
    transformPastedNode: options.transformPastedNode,
    getSelectedEdgeId: () => selection.selectedEdgeId,
    onSelectNodes: (ids) => selection.selectNodes(ids),
    onClearSelection: () => selection.clearSelection(),
    onNodesRemoved: (ids) => {
      for (const id of ids) {
        selection.clearConnectSource(id)
      }
    },
    onStatus,
  })

  return {
    selection,
    clipboardActions,
    buttons,
    history,
    clipboard,
    render,
    revealNode,
    revealNodes,
    highlightNodes,
    onStatus,
  }
}

function createLinearGraph(): Graph {
  return new Graph(
    [
      { id: 'a', label: 'A' },
      { id: 'b', label: 'B' },
      { id: 'c', label: 'C' },
    ],
    [{ id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' }],
  )
}

describe('GraphClipboardActions pasteOnEdge', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('splits the edge, records one undoable history entry, selects/reveals the pasted node, and supports undo/redo', async () => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0)
      return 0
    })

    const graph = createLinearGraph()
    const {
      selection,
      clipboardActions,
      history,
      render,
      revealNodes,
      highlightNodes,
      onStatus,
    } = createHarness(graph)

    selection.selectNode('c')
    clipboardActions.copyNodes(selection.selectedNodeIds)
    selection.selectEdge('ab')

    await clipboardActions.pasteOnEdge('ab')

    expect(graph.nodes).toHaveLength(4)
    const pastedNode = graph.nodes.find((node) => node.label === 'C (copy)')
    expect(pastedNode).toBeDefined()
    expect(graph.edges.some((edge) => edge.id === 'ab')).toBe(false)
    expect(graph.edges.map(({ sourceNodeId, targetNodeId }) => [sourceNodeId, targetNodeId])).toEqual([
      ['a', pastedNode!.id],
      [pastedNode!.id, 'b'],
    ])
    expect(history.canUndo).toBe(true)
    expect(history.undoLabel).toBe('Paste node on edge')
    expect(selection.selectionType).toBe('node')
    expect(selection.selectedNodeId).toBe(pastedNode!.id)
    expect(render).toHaveBeenCalledTimes(1)
    expect(highlightNodes).toHaveBeenCalledWith([pastedNode!.id])
    expect(revealNodes).toHaveBeenCalledWith([pastedNode!.id])
    expect(onStatus).toHaveBeenLastCalledWith('Pasted 1 node on edge.')

    const undoEntry = history.undo()
    expect(undoEntry?.message).toBe('Pasted node removed.')
    expect(graph.nodes).toHaveLength(3)
    expect(graph.edges.map((edge) => edge.id)).toEqual(['ab'])

    history.redo()
    expect(graph.nodes).toHaveLength(4)
    expect(graph.edges.map(({ sourceNodeId, targetNodeId }) => [sourceNodeId, targetNodeId])).toEqual([
      ['a', pastedNode!.id],
      [pastedNode!.id, 'b'],
    ])
  })

  it('pastes a cut fragment onto the target edge, downgrades clipboard to copy, and pastes standalone afterwards', async () => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0)
      return 0
    })

    const graph = new Graph(
      [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
        { id: 'c', label: 'C' },
        { id: 'd', label: 'D' },
      ],
      [
        { id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' },
        { id: 'cd', sourceNodeId: 'c', targetNodeId: 'd' },
      ],
    )
    const { selection, clipboardActions, history, clipboard } = createHarness(graph)

    selection.selectNode('c')
    expect(clipboardActions.cutNodes(selection.selectedNodeIds)).toBe(true)
    expect(clipboard.kind).toBe('cut')

    await clipboardActions.pasteOnEdge('ab')

    expect(clipboard.kind).toBe('copy')
    expect(history.undoLabel).toBe('Paste cut node on edge')
    const pastedOnEdge = graph.nodes.find((node) => node.label === 'C')
    expect(pastedOnEdge).toBeDefined()
    expect(selection.selectionType).toBe('node')
    expect(selection.selectedNodeId).toBe(pastedOnEdge!.id)
    expect(graph.edges.map(({ sourceNodeId, targetNodeId }) => [sourceNodeId, targetNodeId])).toEqual([
      ['a', pastedOnEdge!.id],
      [pastedOnEdge!.id, 'b'],
    ])

    await clipboardActions.paste()

    const standaloneCopy = graph.nodes.find((node) => node.label === 'C (copy)')
    expect(standaloneCopy).toBeDefined()
    expect(graph.edges.map(({ sourceNodeId, targetNodeId }) => [sourceNodeId, targetNodeId])).toEqual([
      ['a', pastedOnEdge!.id],
      [pastedOnEdge!.id, 'b'],
    ])
  })

  it('delegates paste() to pasteOnEdge when an edge is selected unless standalone is true', async () => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0)
      return 0
    })

    const graph = createLinearGraph()
    const { selection, clipboardActions } = createHarness(graph)

    selection.selectNode('c')
    clipboardActions.copyNodes(selection.selectedNodeIds)
    selection.selectEdge('ab')

    await clipboardActions.paste()

    const spliced = graph.nodes.find((node) => node.label === 'C (copy)')
    expect(spliced).toBeDefined()
    expect(graph.edges.some((edge) => edge.id === 'ab')).toBe(false)
    expect(graph.edges.map(({ sourceNodeId, targetNodeId }) => [sourceNodeId, targetNodeId])).toEqual([
      ['a', spliced!.id],
      [spliced!.id, 'b'],
    ])

    const [firstNewEdge] = graph.edges
    selection.selectEdge(firstNewEdge.id)

    await clipboardActions.paste({ standalone: true })

    expect(graph.nodes.some((node) => node.label === 'C (copy 2)')).toBe(true)
    expect(graph.edges.some((edge) => edge.id === firstNewEdge.id)).toBe(true)
    expect(graph.edges).toHaveLength(2)
  })

  it('leaves graph, history, and cut clipboard untouched when edgeId does not exist', async () => {
    const graph = createLinearGraph()
    const { selection, clipboardActions, history, clipboard, onStatus } = createHarness(graph)

    selection.selectNode('c')
    clipboardActions.cutNodes(selection.selectedNodeIds)
    const undoCountBefore = history.undoLabel
    expect(clipboard.kind).toBe('cut')

    await clipboardActions.pasteOnEdge('missing-edge')

    expect(graph.nodes.map((node) => node.id)).toEqual(['a', 'b'])
    expect(graph.edges.map((edge) => edge.id)).toEqual(['ab'])
    expect(clipboard.kind).toBe('cut')
    expect(history.undoLabel).toBe(undoCountBefore)
    expect(onStatus).toHaveBeenLastCalledWith('Cut "C".', { transient: true })
  })

  it('reports "Nothing to paste." without removing the edge when clipboard is empty', async () => {
    const graph = createLinearGraph()
    const { clipboardActions, history, onStatus } = createHarness(graph)

    await clipboardActions.pasteOnEdge('ab')

    expect(onStatus).toHaveBeenLastCalledWith('Nothing to paste.')
    expect(graph.nodes).toHaveLength(3)
    expect(graph.edges.map((edge) => edge.id)).toEqual(['ab'])
    expect(history.canUndo).toBe(false)
  })
})

describe('GraphClipboardActions pasteAfterNode, positioned/cascaded paste, and multi-node fragments', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('pastes copied node downstream of a target node via pasteAfterNode and supports undo', async () => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0)
      return 0
    })

    const graph = createLinearGraph()
    const { selection, clipboardActions, history, onStatus } = createHarness(graph)

    selection.selectNode('c')
    clipboardActions.copyNodes(selection.selectedNodeIds)

    await clipboardActions.pasteAfterNode('b')

    const pasted = graph.nodes.find((node) => node.label === 'C (copy)')
    expect(pasted).toBeDefined()
    expect(graph.edges.some((edge) => edge.sourceNodeId === 'b' && edge.targetNodeId === pasted!.id)).toBe(true)
    expect(history.undoLabel).toBe('Paste connected node')
    expect(onStatus).toHaveBeenLastCalledWith('Pasted 1 node connected.')

    history.undo()
    expect(graph.nodes).toHaveLength(3)
    expect(graph.edges.map((edge) => edge.id)).toEqual(['ab'])
  })

  it('cascades repeated pastes and anchors explicit position pastes', async () => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0)
      return 0
    })

    const graph = new Graph(
      [{ id: 'a', label: 'A', position: { x: 50, y: 60 } }],
      [],
    )
    const { selection, clipboardActions } = createHarness(graph)

    selection.selectNode('a')
    clipboardActions.copyNodes(selection.selectedNodeIds)

    await clipboardActions.paste()
    await clipboardActions.paste()
    await clipboardActions.paste({ standalone: true, position: { x: 400, y: 300 } })

    expect(graph.getNode(graph.nodes[1].id)?.position).toEqual({ x: 90, y: 100 })
    expect(graph.getNode(graph.nodes[2].id)?.position).toEqual({ x: 130, y: 140 })
    expect(graph.getNode(graph.nodes[3].id)?.position).toEqual({ x: 400, y: 300 })
  })

  it('passes transformPastedNode into copy and cut pastes', async () => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0)
      return 0
    })

    const graph = new Graph([{ id: 'a', label: 'A' }], [])
    ;(graph.nodes[0] as { completed?: boolean }).completed = true
    const { selection, clipboardActions } = createHarness(graph, {
      transformPastedNode: (node, kind) => {
        if (kind === 'copy') {
          ;(node as { completed?: boolean }).completed = false
        }
      },
    })

    selection.selectNode('a')
    clipboardActions.copyNodes(selection.selectedNodeIds)
    await clipboardActions.paste()

    const copyNode = graph.nodes.find((node) => node.label === 'A (copy)') as { completed?: boolean }
    expect(copyNode.completed).toBe(false)

    selection.selectNode('a')
    clipboardActions.cutNodes(selection.selectedNodeIds)
    await clipboardActions.paste()
    const cutNode = graph.nodes.find((node) => node.label === 'A') as { completed?: boolean }
    expect(cutNode.completed).toBe(true)
  })

  it('supports multi-node copy/paste, cut/paste, and duplicate', async () => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0)
      return 0
    })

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
    const { selection, clipboardActions, history, onStatus } = createHarness(graph)

    selection.selectNode('a')
    selection.toggleNodeSelection('b')
    clipboardActions.copyNodes(selection.selectedNodeIds)
    expect(onStatus).toHaveBeenLastCalledWith('Copied 2 nodes.', { transient: true })

    await clipboardActions.paste()
    expect(graph.nodes).toHaveLength(5)
    expect(selection.selectedNodeIds).toHaveLength(2)
    expect(onStatus).toHaveBeenLastCalledWith('Pasted 2 nodes.')

    clipboardActions.duplicateNodes(selection.selectedNodeIds)
    await Promise.resolve()
    expect(graph.nodes).toHaveLength(7)

    selection.selectNodes(['a', 'b'])
    expect(clipboardActions.cutNodes(selection.selectedNodeIds)).toBe(true)
    expect(graph.nodes).toHaveLength(5)

    history.undo()
    expect(graph.nodes).toHaveLength(7)
  })

  it('removes temporary bridge edges on cut+paste, avoids connected collisions, and honors itemLabel', async () => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0)
      return 0
    })

    const graph = new Graph(
      [
        { id: 'a', label: 'Plan', position: { x: 100, y: 10 } },
        { id: 'b', label: 'Build', position: { x: 100, y: 110 } },
        { id: 'c', label: 'Ship', position: { x: 100, y: 210 } },
        { id: 'd', label: 'Docs', position: { x: 140, y: 150 } },
      ],
      [
        { id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' },
        { id: 'bc', sourceNodeId: 'b', targetNodeId: 'c' },
        { id: 'ad', sourceNodeId: 'a', targetNodeId: 'd' },
      ],
    )
    const { selection, clipboardActions, history, onStatus } = createHarness(graph, { itemLabel: 'task' })

    // Cut middle node -> creates temporary bridge a -> c and marks history entry as cut
    selection.selectNode('b')
    expect(clipboardActions.cutNodes(selection.selectedNodeIds)).toBe(true)
    expect(history.undoLabel).toBe('Cut task')
    expect(onStatus).toHaveBeenLastCalledWith('Cut "Build".', { transient: true })
    expect(graph.edges.some((e) => e.sourceNodeId === 'a' && e.targetNodeId === 'c')).toBe(true)

    const undoCut = history.undo()
    expect(undoCut?.cut).toBe(true)
    expect(undoCut?.message).toBe('Task "Build" restored.')
    history.redo()

    // Standalone paste of cut node removes the temporary bridge edge cleanly
    await clipboardActions.paste()
    expect(graph.edges.some((e) => e.sourceNodeId === 'a' && e.targetNodeId === 'c')).toBe(false)
    expect(graph.findRedundantEdgeIds().size).toBe(0)
    expect(onStatus).toHaveBeenLastCalledWith('Pasted 1 task.')

    // Standalone copy of a connected node whose +40px offset overlaps connected nodes places away from them
    const pastedBuild = graph.nodes.find((n) => n.label === 'Build')!
    selection.selectNode(pastedBuild.id)
    clipboardActions.copyNodes(selection.selectedNodeIds)
    await clipboardActions.paste()
    const copied = graph.nodes[graph.nodes.length - 1]
    expect(copied.position).toBeDefined()
    expect(copied.position!.x).toBeGreaterThanOrEqual(140 + 100 + 32)
  })
})
