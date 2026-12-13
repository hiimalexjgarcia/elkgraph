import { describe, expect, it } from 'vitest'
import { Graph, type GraphNode } from '../graph/graph'
import {
  createFragment,
  GraphClipboard,
  parseClipboardText,
  pasteFragment,
  pasteFragmentAfterNode,
  pasteFragmentOnEdge,
  serializeFragment,
} from './graph-clipboard'

function createGraph(): Graph {
  return new Graph(
    [
      { id: 'a', label: 'A', position: { x: 10, y: 20 } },
      { id: 'b', label: 'B' },
    ],
    [{ id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' }],
  )
}

describe('createFragment', () => {
  it('copies nodes without edges and preserves extra properties', () => {
    const graph = createGraph()
    ;(graph.nodes[0] as { completed?: boolean }).completed = true

    const fragment = createFragment(graph, ['a'], 'copy')

    expect(fragment).toBeDefined()
    expect(fragment?.kind).toBe('copy')
    expect(fragment?.nodes).toHaveLength(1)
    expect(fragment?.nodes[0]).toMatchObject({
      id: 'a',
      label: 'A',
      position: { x: 10, y: 20 },
      completed: true,
    })
    expect(fragment?.edges).toEqual([])
  })

  it('captures internal edges for multi-node copy while ignoring external edges', () => {
    const graph = new Graph(
      [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
        { id: 'c', label: 'C' },
      ],
      [
        { id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' },
        { id: 'bc', sourceNodeId: 'b', targetNodeId: 'c' },
      ],
    )

    const fragment = createFragment(graph, ['a', 'b'], 'copy')!
    expect(fragment.edges).toEqual([{ sourceNodeId: 'a', targetNodeId: 'b' }])

    const result = pasteFragment(graph, fragment)
    expect(result.nodeIds).toHaveLength(2)
    expect(result.skippedEdges).toBe(0)
    expect(graph.edges.some((edge) =>
      edge.sourceNodeId === result.nodeIds[0] && edge.targetNodeId === result.nodeIds[1])).toBe(true)
  })

  it('cuts nodes together with their incident edges', () => {
    const graph = createGraph()

    const fragment = createFragment(graph, ['a'], 'cut')

    expect(fragment?.edges).toEqual([{ sourceNodeId: 'a', targetNodeId: 'b' }])
  })

  it('returns undefined for an empty selection', () => {
    expect(createFragment(createGraph(), ['missing'], 'copy')).toBeUndefined()
  })
})

describe('clipboard serialization', () => {
  it('round-trips a fragment through the versioned envelope', () => {
    const fragment = createFragment(createGraph(), ['a'], 'cut')

    const parsed = parseClipboardText(serializeFragment(fragment!))

    expect(parsed).toEqual(fragment)
  })

  it('rejects unrelated or invalid payloads', () => {
    expect(parseClipboardText('hello')).toBeUndefined()
    expect(parseClipboardText('{}')).toBeUndefined()
    expect(parseClipboardText(JSON.stringify({ elkgraph: 2, fragment: {} }))).toBeUndefined()
    expect(parseClipboardText(JSON.stringify({
      elkgraph: 1,
      fragment: { version: 1, kind: 'copy', nodes: [], edges: [] },
    }))).toBeUndefined()
  })

  it('drops prototype-polluting keys from imported nodes', () => {
    const text = '{"elkgraph":1,"fragment":{"version":1,"kind":"copy","nodes":[{"id":"a","label":"A","__proto__":{"polluted":true},"constructor":"bad"}],"edges":[]}}'

    const fragment = parseClipboardText(text)

    expect(Object.prototype.hasOwnProperty.call(fragment?.nodes[0], '__proto__')).toBe(false)
    expect(Object.prototype.hasOwnProperty.call(fragment?.nodes[0], 'constructor')).toBe(false)
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined()
  })
})

describe('pasteFragment', () => {
  it('creates new IDs, de-duplicates copied labels and keeps properties', () => {
    const graph = createGraph()
    ;(graph.nodes[0] as { completed?: boolean }).completed = true
    const fragment = createFragment(graph, ['a'], 'copy')!

    const result = pasteFragment(graph, fragment)

    expect(result.nodeIds).toHaveLength(1)
    expect(result.nodeIds[0]).not.toBe('a')
    expect(result.skippedEdges).toBe(0)
    const pasted = graph.getNode(result.nodeIds[0])
    expect(pasted?.label).toBe('A (copy)')
    expect((pasted as { completed?: boolean }).completed).toBe(true)
  })

  it('restores cut connections to surviving neighbours', () => {
    const graph = createGraph()
    const fragment = createFragment(graph, ['a'], 'cut')!
    graph.removeNode('a')

    const result = pasteFragment(graph, fragment)

    expect(result.skippedEdges).toBe(0)
    expect(graph.edges).toHaveLength(1)
    expect(graph.edges[0].sourceNodeId).toBe(result.nodeIds[0])
    expect(graph.edges[0].targetNodeId).toBe('b')
  })

  it('de-duplicates a pasted cut label when that label already exists', () => {
    const graph = createGraph()
    const fragment = createFragment(graph, ['a'], 'cut')!

    const result = pasteFragment(graph, fragment)

    expect(graph.getNode(result.nodeIds[0])?.label).toBe('A (copy)')
  })

  it('skips edges with missing endpoints, duplicates or cycles', () => {
    const missing = pasteFragment(createGraph(), {
      version: 1,
      kind: 'cut',
      nodes: [{ id: 'c', label: 'C' }],
      edges: [{ sourceNodeId: 'missing', targetNodeId: 'b' }],
    })
    expect(missing.skippedEdges).toBe(1)

    const duplicate = pasteFragment(createGraph(), {
      version: 1,
      kind: 'cut',
      nodes: [{ id: 'c', label: 'C' }],
      edges: [{ sourceNodeId: 'a', targetNodeId: 'b' }],
    })
    expect(duplicate.skippedEdges).toBe(1)

    const cycle = pasteFragment(createGraph(), {
      version: 1,
      kind: 'cut',
      nodes: [{ id: 'c', label: 'C' }],
      edges: [{ sourceNodeId: 'b', targetNodeId: 'a' }],
    })
    expect(cycle.skippedEdges).toBe(1)
  })

  it('prevents nested (copy) (copy) labels when copying an already-copied node', () => {
    const graph = new Graph(
      [
        { id: 'a', label: 'Build' },
        { id: 'b', label: 'Build (copy)' },
      ],
      [],
    )
    const fragment = createFragment(graph, ['b'], 'copy')!

    const first = pasteFragment(graph, fragment)
    expect(graph.getNode(first.nodeIds[0])?.label).toBe('Build (copy 2)')

    const fragment2 = createFragment(graph, [first.nodeIds[0]], 'copy')!
    const second = pasteFragment(graph, fragment2)
    expect(graph.getNode(second.nodeIds[0])?.label).toBe('Build (copy 3)')
  })

  it('applies cascaded offsetStep and explicit position anchoring', () => {
    const graph = new Graph(
      [
        { id: 'a', label: 'A', position: { x: 100, y: 50 } },
        { id: 'b', label: 'B', position: { x: 140, y: 90 } },
      ],
      [{ id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' }],
    )
    const single = createFragment(graph, ['a'], 'copy')!
    const cascaded = pasteFragment(graph, single, { offsetStep: 2 })
    expect(graph.getNode(cascaded.nodeIds[0])?.position).toEqual({ x: 180, y: 130 })

    const multi = createFragment(graph, ['a', 'b'], 'copy')!
    const anchored = pasteFragment(graph, multi, { position: { x: 300, y: 200 } })
    expect(graph.getNode(anchored.nodeIds[0])?.position).toEqual({ x: 300, y: 200 })
    expect(graph.getNode(anchored.nodeIds[1])?.position).toEqual({ x: 340, y: 240 })
  })

  it('runs transformNode hook with fragment kind across all paste helpers', () => {
    const graph = new Graph(
      [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
      ],
      [{ id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' }],
    )
    ;(graph.nodes[0] as { completed?: boolean }).completed = true

    const copyFrag = createFragment(graph, ['a'], 'copy')!
    const cutFrag = createFragment(graph, ['a'], 'cut')!
    const transformNode = (node: GraphNode, kind: 'copy' | 'cut') => {
      if (kind === 'copy') {
        ;(node as GraphNode & { completed?: boolean }).completed = false
      }
    }

    const r1 = pasteFragment(graph, copyFrag, { transformNode })
    expect((graph.getNode(r1.nodeIds[0]) as { completed?: boolean }).completed).toBe(false)

    const r2 = pasteFragmentOnEdge(graph, copyFrag, 'ab', { transformNode })
    expect((graph.getNode(r2.nodeIds[0]) as { completed?: boolean }).completed).toBe(false)

    const r3 = pasteFragmentAfterNode(graph, cutFrag, 'b', { transformNode })
    expect((graph.getNode(r3.nodeIds[0]) as { completed?: boolean }).completed).toBe(true)
  })
})

describe('pasteFragmentAfterNode', () => {
  it('connects a copied node downstream of the parent node', () => {
    const graph = createGraph()
    const fragment = createFragment(graph, ['a'], 'copy')!

    const result = pasteFragmentAfterNode(graph, fragment, 'b')

    expect(result.nodeIds).toHaveLength(1)
    expect(result.skippedEdges).toBe(0)
    const pastedId = result.nodeIds[0]
    expect(graph.getNode(pastedId)?.label).toBe('A (copy)')
    expect(graph.getNode(pastedId)?.position).toBeUndefined()
    expect(graph.edges.some((edge) => edge.sourceNodeId === 'b' && edge.targetNodeId === pastedId)).toBe(true)
  })

  it('ignores stale incident edges from a cut fragment when pasting after a node', () => {
    const graph = new Graph(
      [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
        { id: 'c', label: 'C' },
      ],
      [{ id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' }],
    )
    const fragment = createFragment(graph, ['a'], 'cut')!
    graph.removeNode('a')

    const result = pasteFragmentAfterNode(graph, fragment, 'c')

    expect(result.skippedEdges).toBe(0)
    const pastedId = result.nodeIds[0]
    expect(graph.getNode(pastedId)?.label).toBe('A')
    expect(graph.edges.map(({ sourceNodeId, targetNodeId }) => [sourceNodeId, targetNodeId])).toEqual([
      ['c', pastedId],
    ])
  })

  it('connects a multi-node chain and parallel fragment downstream of the parent node', () => {
    const graph = new Graph(
      [
        { id: 'p', label: 'Parent' },
        { id: 'x', label: 'X' },
        { id: 'y', label: 'Y' },
      ],
      [{ id: 'xy', sourceNodeId: 'x', targetNodeId: 'y' }],
    )
    const chain = createFragment(graph, ['x', 'y'], 'copy')!
    const chainResult = pasteFragmentAfterNode(graph, chain, 'p')
    const [x1, y1] = chainResult.nodeIds
    expect(graph.edges.some((edge) => edge.sourceNodeId === 'p' && edge.targetNodeId === x1)).toBe(true)
    expect(graph.edges.some((edge) => edge.sourceNodeId === x1 && edge.targetNodeId === y1)).toBe(true)
    expect(graph.edges.some((edge) => edge.sourceNodeId === 'p' && edge.targetNodeId === y1)).toBe(false)

    const parallelGraph = new Graph(
      [
        { id: 'p', label: 'Parent' },
        { id: 'x', label: 'X' },
        { id: 'y', label: 'Y' },
      ],
      [],
    )
    const parallel = createFragment(parallelGraph, ['x', 'y'], 'copy')!
    const parallelResult = pasteFragmentAfterNode(parallelGraph, parallel, 'p')
    const [px, py] = parallelResult.nodeIds
    expect(parallelGraph.edges.map(({ sourceNodeId, targetNodeId }) => [sourceNodeId, targetNodeId])).toEqual([
      ['p', px],
      ['p', py],
    ])
  })

  it('returns an empty result without mutating when parent node is missing or fragment is empty', () => {
    const graph = createGraph()

    expect(pasteFragmentAfterNode(graph, createFragment(graph, ['a'], 'copy')!, 'missing')).toEqual({
      nodeIds: [],
      skippedEdges: 0,
    })
    expect(pasteFragmentAfterNode(graph, { version: 1, kind: 'copy', nodes: [], edges: [] }, 'a')).toEqual({
      nodeIds: [],
      skippedEdges: 0,
    })
    expect(graph.nodes).toHaveLength(2)
    expect(graph.edges).toHaveLength(1)
  })
})

describe('pasteFragmentOnEdge', () => {
  it('splices a copied node between the edge endpoints, omits position, de-duplicates label, and keeps properties', () => {
    const graph = createGraph()
    ;(graph.nodes[0] as { completed?: boolean }).completed = true
    const fragment = createFragment(graph, ['a'], 'copy')!

    const result = pasteFragmentOnEdge(graph, fragment, 'ab')

    expect(result.nodeIds).toHaveLength(1)
    expect(result.skippedEdges).toBe(0)
    const pastedId = result.nodeIds[0]
    expect(pastedId).not.toBe('a')
    const pasted = graph.getNode(pastedId)
    expect(pasted?.label).toBe('A (copy)')
    expect(pasted?.position).toBeUndefined()
    expect((pasted as { completed?: boolean }).completed).toBe(true)
    expect(graph.edges.some((edge) => edge.id === 'ab')).toBe(false)
    expect(graph.edges.map(({ sourceNodeId, targetNodeId }) => [sourceNodeId, targetNodeId])).toEqual([
      ['a', pastedId],
      [pastedId, 'b'],
    ])
  })

  it('pastes a cut node onto another edge without restoring stale incident edges', () => {
    const graph = new Graph(
      [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
        { id: 'u', label: 'U' },
        { id: 'v', label: 'V' },
      ],
      [
        { id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' },
        { id: 'uv', sourceNodeId: 'u', targetNodeId: 'v' },
      ],
    )
    const fragment = createFragment(graph, ['a'], 'cut')!
    graph.removeNode('a')

    const result = pasteFragmentOnEdge(graph, fragment, 'uv')

    expect(result.nodeIds).toHaveLength(1)
    expect(result.skippedEdges).toBe(0)
    const pastedId = result.nodeIds[0]
    expect(graph.getNode(pastedId)?.label).toBe('A')
    expect(graph.edges.map(({ sourceNodeId, targetNodeId }) => [sourceNodeId, targetNodeId])).toEqual([
      ['u', pastedId],
      [pastedId, 'v'],
    ])
  })

  it('pastes a cut node back onto the bridge edge created when it was removed', () => {
    const graph = new Graph(
      [
        { id: 'a', label: 'A' },
        { id: 'm', label: 'Middle' },
        { id: 'b', label: 'B' },
      ],
      [
        { id: 'am', sourceNodeId: 'a', targetNodeId: 'm' },
        { id: 'mb', sourceNodeId: 'm', targetNodeId: 'b' },
      ],
    )
    const fragment = createFragment(graph, ['m'], 'cut')!
    graph.removeNode('m')
    expect(graph.edges).toHaveLength(1)
    const bridgeEdgeId = graph.edges[0].id

    const result = pasteFragmentOnEdge(graph, fragment, bridgeEdgeId)

    expect(result.nodeIds).toHaveLength(1)
    expect(result.skippedEdges).toBe(0)
    const pastedId = result.nodeIds[0]
    expect(graph.getNode(pastedId)?.label).toBe('Middle')
    expect(graph.edges.some((edge) => edge.id === bridgeEdgeId)).toBe(false)
    expect(graph.edges.map(({ sourceNodeId, targetNodeId }) => [sourceNodeId, targetNodeId])).toEqual([
      ['a', pastedId],
      [pastedId, 'b'],
    ])
  })

  it('splices a multi-node chain fragment sequentially onto the target edge', () => {
    const graph = new Graph(
      [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
        { id: 'x', label: 'X' },
        { id: 'y', label: 'Y' },
      ],
      [
        { id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' },
        { id: 'xy', sourceNodeId: 'x', targetNodeId: 'y' },
      ],
    )
    const fragment = createFragment(graph, ['x', 'y'], 'copy')!

    const result = pasteFragmentOnEdge(graph, fragment, 'ab')

    expect(result.nodeIds).toHaveLength(2)
    expect(result.skippedEdges).toBe(0)
    const [xPrime, yPrime] = result.nodeIds
    expect(graph.edges.some((edge) => edge.id === 'ab')).toBe(false)
    expect(graph.edges.map(({ sourceNodeId, targetNodeId }) => [sourceNodeId, targetNodeId])).toEqual([
      ['x', 'y'],
      [xPrime, yPrime],
      ['a', xPrime],
      [yPrime, 'b'],
    ])
  })

  it('splices a disconnected multi-node fragment in parallel onto the target edge', () => {
    const graph = new Graph(
      [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
        { id: 'x', label: 'X' },
        { id: 'y', label: 'Y' },
      ],
      [{ id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' }],
    )
    const fragment = createFragment(graph, ['x', 'y'], 'copy')!

    const result = pasteFragmentOnEdge(graph, fragment, 'ab')

    expect(result.nodeIds).toHaveLength(2)
    expect(result.skippedEdges).toBe(0)
    const [xPrime, yPrime] = result.nodeIds
    expect(graph.edges.map(({ sourceNodeId, targetNodeId }) => [sourceNodeId, targetNodeId])).toEqual([
      ['a', xPrime],
      ['a', yPrime],
      [xPrime, 'b'],
      [yPrime, 'b'],
    ])
  })

  it('returns an empty result without mutating the graph when edgeId is missing or fragment has no nodes', () => {
    const graph = createGraph()

    const missingEdge = pasteFragmentOnEdge(graph, createFragment(graph, ['a'], 'copy')!, 'missing')
    expect(missingEdge).toEqual({ nodeIds: [], skippedEdges: 0 })
    expect(graph.nodes).toHaveLength(2)
    expect(graph.edges.map((edge) => edge.id)).toEqual(['ab'])

    const emptyFragment = pasteFragmentOnEdge(graph, {
      version: 1,
      kind: 'copy',
      nodes: [],
      edges: [],
    }, 'ab')
    expect(emptyFragment).toEqual({ nodeIds: [], skippedEdges: 0 })
    expect(graph.nodes).toHaveLength(2)
    expect(graph.edges.map((edge) => edge.id)).toEqual(['ab'])
  })
})

describe('GraphClipboard', () => {
  it('mirrors writes to the system clipboard', () => {
    const writes: string[] = []
    const clipboard = new GraphClipboard((text) => {
      writes.push(text)
      return Promise.resolve()
    })

    const fragment = createFragment(createGraph(), ['a'], 'copy')!
    clipboard.write(fragment)

    expect(clipboard.hasContent).toBe(true)
    expect(writes).toHaveLength(1)
    expect(parseClipboardText(writes[0])).toEqual(fragment)
  })

  it('imports our envelope but rejects unrelated text', () => {
    const clipboard = new GraphClipboard(() => Promise.resolve())
    const fragment = createFragment(createGraph(), ['a'], 'copy')!

    expect(clipboard.importText('hello')).toBe(false)
    expect(clipboard.hasContent).toBe(false)

    expect(clipboard.importText(serializeFragment(fragment))).toBe(true)
    expect(clipboard.read()).toEqual(fragment)
  })

  it('returns defensive copies', () => {
    const clipboard = new GraphClipboard(() => Promise.resolve())
    const fragment = createFragment(createGraph(), ['a'], 'copy')!
    clipboard.write(fragment)

    const first = clipboard.read()!
    first.nodes[0].label = 'Changed'

    expect(clipboard.read()?.nodes[0].label).toBe('A')
  })

  it('downgrades a consumed cut fragment to a copy and rejects re-importing the stale cut text', () => {
    const writes: string[] = []
    const clipboard = new GraphClipboard((text) => {
      writes.push(text)
      return Promise.resolve()
    })
    const graph = new Graph(
      [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
        { id: 'c', label: 'C' },
      ],
      [
        { id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' },
        { id: 'bc', sourceNodeId: 'b', targetNodeId: 'c' },
      ],
    )
    const cutFragment = createFragment(graph, ['a', 'b'], 'cut')!
    clipboard.write(cutFragment)
    const originalCutText = writes[0]

    clipboard.consumeCut()

    expect(clipboard.kind).toBe('copy')
    expect(clipboard.read()?.edges).toEqual([{ sourceNodeId: 'a', targetNodeId: 'b' }])
    expect(writes).toHaveLength(2)
    expect(parseClipboardText(writes[1])?.kind).toBe('copy')
    expect(clipboard.importText(originalCutText)).toBe(false)
    expect(clipboard.kind).toBe('copy')

    const freshCopy = createFragment(graph, ['c'], 'copy')!
    expect(clipboard.importText(serializeFragment(freshCopy))).toBe(true)
    expect(clipboard.read()).toEqual(freshCopy)
  })

  it('notifies subscribers when clipboard content changes and respects unsubscribe', () => {
    const clipboard = new GraphClipboard(() => Promise.resolve())
    const graph = createGraph()
    let notifications = 0
    const unsubscribe = clipboard.subscribe(() => {
      notifications += 1
    })

    const cutFragment = createFragment(graph, ['a'], 'cut')!
    clipboard.write(cutFragment)
    clipboard.consumeCut()
    expect(clipboard.importText('unrelated text')).toBe(false)

    const copyFragment = createFragment(graph, ['b'], 'copy')!
    expect(clipboard.importText(serializeFragment(copyFragment))).toBe(true)

    clipboard.clear()
    clipboard.clear()
    expect(notifications).toBe(4)

    unsubscribe()
    clipboard.write(copyFragment)
    expect(notifications).toBe(4)
  })

  it('tracks summary and resets cascade paste step on write, importText, and clear', () => {
    const clipboard = new GraphClipboard(() => Promise.resolve())
    const graph = createGraph()
    expect(clipboard.summary).toBeUndefined()

    const single = createFragment(graph, ['a'], 'copy')!
    clipboard.write(single)
    expect(clipboard.summary).toEqual({ count: 1, firstLabel: 'A', kind: 'copy' })
    expect(clipboard.nextPasteOffsetStep()).toBe(1)
    expect(clipboard.nextPasteOffsetStep()).toBe(2)

    const multi = createFragment(graph, ['a', 'b'], 'cut')!
    clipboard.write(multi)
    expect(clipboard.summary).toEqual({ count: 2, firstLabel: 'A', kind: 'cut' })
    expect(clipboard.nextPasteOffsetStep()).toBe(1)

    clipboard.importText(serializeFragment(single))
    expect(clipboard.nextPasteOffsetStep()).toBe(1)

    clipboard.clear()
    expect(clipboard.summary).toBeUndefined()
    expect(clipboard.nextPasteOffsetStep()).toBe(1)
  })

  it('ignores stale system clipboard payloads after a failed write and preserves cascade on matching text', async () => {
    const clipboard = new GraphClipboard(() => Promise.resolve(false))
    const graph = createGraph()
    const olderText = serializeFragment(createFragment(graph, ['a'], 'copy')!, 1000)
    const newerFragment = createFragment(graph, ['b'], 'copy')!

    clipboard.write(newerFragment)
    await Promise.resolve()

    expect(clipboard.importText(olderText)).toBe(false)
    expect(clipboard.importText(serializeFragment(createFragment(graph, ['a'], 'copy')!))).toBe(false)
    expect(clipboard.read()?.nodes[0].label).toBe('B')

    expect(clipboard.nextPasteOffsetStep()).toBe(1)
    const sameWritten = serializeFragment(newerFragment, Date.now() + 1000)
    const successClipboard = new GraphClipboard(() => Promise.resolve(true))
    let writtenPayload = ''
    const trackingClipboard = new GraphClipboard((text) => {
      writtenPayload = text
      return Promise.resolve(true)
    })
    trackingClipboard.write(newerFragment)
    await Promise.resolve()
    expect(trackingClipboard.nextPasteOffsetStep()).toBe(1)
    expect(trackingClipboard.importText(writtenPayload)).toBe(true)
    expect(trackingClipboard.nextPasteOffsetStep()).toBe(2)

    successClipboard.write(newerFragment)
    await Promise.resolve()
    expect(successClipboard.importText(sameWritten)).toBe(true)
    expect(successClipboard.nextPasteOffsetStep()).toBe(1)
  })

  it('cleans up temporary bridge edges on standalone cut paste while keeping pre-existing edges', () => {
    const graph = new Graph(
      [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
        { id: 'c', label: 'C' },
      ],
      [
        { id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' },
        { id: 'bc', sourceNodeId: 'b', targetNodeId: 'c' },
      ],
    )
    const cutFragment = createFragment(graph, ['b'], 'cut')!
    graph.removeNode('b')
    cutFragment.bridgeEdges = [{ sourceNodeId: 'a', targetNodeId: 'c' }]

    const result = pasteFragment(graph, cutFragment)
    expect(result.skippedEdges).toBe(0)
    expect(graph.edges.some((e) => e.sourceNodeId === 'a' && e.targetNodeId === 'c')).toBe(false)
    expect(graph.findRedundantEdgeIds().size).toBe(0)

    const preExistingGraph = new Graph(
      [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
        { id: 'c', label: 'C' },
      ],
      [
        { id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' },
        { id: 'bc', sourceNodeId: 'b', targetNodeId: 'c' },
        { id: 'ac', sourceNodeId: 'a', targetNodeId: 'c' },
      ],
    )
    const preExistingCut = createFragment(preExistingGraph, ['b'], 'cut')!
    preExistingGraph.removeNode('b')
    pasteFragment(preExistingGraph, preExistingCut)
    expect(preExistingGraph.edges.some((e) => e.id === 'ac')).toBe(true)
  })
})
