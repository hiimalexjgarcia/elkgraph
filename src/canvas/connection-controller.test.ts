import { afterEach, describe, expect, it, vi } from 'vitest'
import { Graph } from '../graph/graph'
import { classifyConnectionDrop, connectNodes, GraphConnectionController } from './connection-controller'

function graphFixture(): Graph {
  return new Graph(
    [
      { id: 'a', label: 'a' },
      { id: 'b', label: 'b' },
      { id: 'c', label: 'c' },
    ],
    [
      { id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' },
      { id: 'bc', sourceNodeId: 'b', targetNodeId: 'c' },
    ],
  )
}

describe('classifyConnectionDrop', () => {
  it('returns "connect" for a new, valid edge', () => {
    // a→c is new and does not close a loop (c has no outgoing edges).
    expect(classifyConnectionDrop(graphFixture(), 'a', 'c')).toBe('connect')
  })

  it('returns "self" when source and target are the same node', () => {
    expect(classifyConnectionDrop(graphFixture(), 'a', 'a')).toBe('self')
  })

  it('returns "duplicate" when the edge already exists', () => {
    expect(classifyConnectionDrop(graphFixture(), 'a', 'b')).toBe('duplicate')
  })

  it('returns "cycle" when the edge would close a loop', () => {
    // c→a would create a→b→c→a.
    expect(classifyConnectionDrop(graphFixture(), 'c', 'a')).toBe('cycle')
  })
})

describe('connectNodes', () => {
  it('adds a valid edge and reports success', () => {
    const graph = graphFixture()

    expect(connectNodes(graph, 'a', 'c')).toEqual({ ok: true })
    expect(graph.edges.some(({ sourceNodeId, targetNodeId }) =>
      sourceNodeId === 'a' && targetNodeId === 'c')).toBe(true)
  })

  it('returns a user-facing reason without changing the graph when invalid', () => {
    const graph = graphFixture()

    expect(connectNodes(graph, 'a', 'b')).toEqual({
      ok: false,
      message: 'Those nodes are already connected.',
    })
    expect(graph.edges).toHaveLength(2)
  })
})

describe('GraphConnectionController pointer filtering', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('ignores touch presses on endpoints while allowing mouse and pen drags', () => {
    const listeners = new Map<string, (event: unknown) => void>()
    const container = {
      addEventListener: (type: string, cb: (event: unknown) => void) => listeners.set(type, cb),
      removeEventListener: (type: string) => listeners.delete(type),
      dataset: { layoutDirection: 'DOWN' },
    } as unknown as HTMLDivElement

    class FakeElement {
      localName = ''
      classList = { contains: (cls: string) => cls === 'graph-endpoint', add: () => {}, remove: () => {} }
    }
    vi.stubGlobal('HTMLElement', FakeElement)
    vi.stubGlobal('HTMLInputElement', class {})
    vi.stubGlobal('HTMLTextAreaElement', class {})

    const endpoint = new FakeElement()
    const node = new FakeElement() as unknown as {
      id: string
      localName: string
      setPointerCapture: ReturnType<typeof vi.fn>
      hasPointerCapture: () => boolean
      releasePointerCapture: () => void
      classList: { contains: (cls: string) => boolean; add: () => void; remove: () => void }
    }
    node.id = 'a'
    node.localName = 'graph-node'
    node.setPointerCapture = vi.fn()
    node.hasPointerCapture = () => false
    node.releasePointerCapture = () => {}
    node.classList = { contains: () => false, add: () => {}, remove: () => {} }

    const controller = new GraphConnectionController({
      graph: graphFixture(),
      container,
      canvasPointFromClient: () => undefined,
      addConnectedNode: async () => { throw new Error('unused') },
      render: () => {},
      onStatus: () => {},
      onSelectNode: () => {},
      suppressClick: () => {},
    })
    controller.mount()

    const down = listeners.get('pointerdown')!
    down({ pointerType: 'touch', button: 0, pointerId: 1, clientX: 0, clientY: 0, composedPath: () => [endpoint, node] })
    expect(node.setPointerCapture).not.toHaveBeenCalled()

    down({ pointerType: 'pen', button: 0, pointerId: 2, clientX: 0, clientY: 0, composedPath: () => [endpoint, node] })
    expect(node.setPointerCapture).toHaveBeenCalledWith(2)
    listeners.get('pointercancel')?.({ pointerId: 2 })

    down({ pointerType: 'mouse', button: 0, pointerId: 3, clientX: 0, clientY: 0, composedPath: () => [endpoint, node] })
    expect(node.setPointerCapture).toHaveBeenCalledWith(3)

    controller.dispose()
  })
})