import { describe, expect, it } from 'vitest'
import { Graph, nextUniqueLabel, type GraphNode } from './graph'

describe('Graph.getConnectedNodeIds', () => {
  it('returns unique node IDs from edges, excluding isolated nodes', () => {
    const graph = new Graph(
      [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
        { id: 'isolated', label: 'Isolated' },
      ],
      [
        { id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' },
        { id: 'ba', sourceNodeId: 'b', targetNodeId: 'a' },
      ],
    )

    expect(graph.getConnectedNodeIds()).toEqual(new Set(['a', 'b']))
  })
})

describe('Graph neighbour queries', () => {
  const graph = new Graph(
    [
      { id: 'a', label: 'A' },
      { id: 'b', label: 'B' },
      { id: 'c', label: 'C' },
    ],
    [
      { id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' },
      { id: 'ac', sourceNodeId: 'a', targetNodeId: 'c' },
      { id: 'bc', sourceNodeId: 'b', targetNodeId: 'c' },
    ],
  )

  it('finds a node by id', () => {
    expect(graph.getNode('b')?.label).toBe('B')
    expect(graph.getNode('missing')).toBeUndefined()
  })

  it('returns incoming and outgoing edges', () => {
    expect(graph.getIncomingEdges('c').map((edge) => edge.id)).toEqual(['ac', 'bc'])
    expect(graph.getOutgoingEdges('a').map((edge) => edge.id)).toEqual(['ab', 'ac'])
    expect(graph.getIncomingEdges('a')).toEqual([])
    expect(graph.getOutgoingEdges('c')).toEqual([])
  })

  it('returns predecessor and successor ids', () => {
    expect(graph.getPredecessorIds('c')).toEqual(['a', 'b'])
    expect(graph.getSuccessorIds('a')).toEqual(['b', 'c'])
    expect(graph.getPredecessorIds('a')).toEqual([])
    expect(graph.getSuccessorIds('c')).toEqual([])
  })
})

describe('Graph cycle prevention', () => {
  const buildGraph = (): Graph => new Graph(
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

  it('detects a back-edge that would close a cycle', () => {
    const graph = buildGraph()

    expect(graph.wouldCreateCycle('c', 'a')).toBe(true)
  })

  it('detects a self-loop as a cycle', () => {
    const graph = buildGraph()

    expect(graph.wouldCreateCycle('a', 'a')).toBe(true)
  })

  it('allows an edge that does not form a cycle', () => {
    const graph = buildGraph()

    expect(graph.wouldCreateCycle('a', 'c')).toBe(false)
    expect(() => graph.addEdge('a', 'c')).not.toThrow()
  })

  it('rejects an edge that would create a cycle', () => {
    const graph = buildGraph()

    expect(() => graph.addEdge('c', 'a')).toThrow(/cycle/)
    expect(graph.edges).toHaveLength(2)
  })
})

describe('Graph redundant edge detection', () => {
  it('flags a transitive shortcut as redundant', () => {
    // C→A, C→B, B→A : C→A is redundant (C→B→A exists)
    const graph = new Graph(
      [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
        { id: 'c', label: 'C' },
      ],
      [
        { id: 'ca', sourceNodeId: 'c', targetNodeId: 'a' },
        { id: 'cb', sourceNodeId: 'c', targetNodeId: 'b' },
        { id: 'ba', sourceNodeId: 'b', targetNodeId: 'a' },
      ],
    )

    expect(graph.findRedundantEdgeIds()).toEqual(new Set(['ca']))
  })

  it('returns an empty set when no edge is redundant', () => {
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

    expect(graph.findRedundantEdgeIds()).toEqual(new Set())
  })

  it('flags multiple redundant edges in a diamond', () => {
    // A→B, A→C, B→D, C→D, A→D : A→D is redundant
    const graph = new Graph(
      [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
        { id: 'c', label: 'C' },
        { id: 'd', label: 'D' },
      ],
      [
        { id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' },
        { id: 'ac', sourceNodeId: 'a', targetNodeId: 'c' },
        { id: 'bd', sourceNodeId: 'b', targetNodeId: 'd' },
        { id: 'cd', sourceNodeId: 'c', targetNodeId: 'd' },
        { id: 'ad', sourceNodeId: 'a', targetNodeId: 'd' },
      ],
    )

    expect(graph.findRedundantEdgeIds()).toEqual(new Set(['ad']))
  })
})

describe('Graph duplicate edge prevention', () => {
  const buildGraph = (): Graph => new Graph(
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

  it('detects when an edge already exists', () => {
    const graph = buildGraph()

    expect(graph.wouldCreateDuplicate('a', 'b')).toBe(true)
  })

  it('allows a reverse edge between unrelated nodes', () => {
    const graph = buildGraph()
    // a→b and b→c exist. c→a would be a cycle; but a fresh graph
    // with only a→b allows b←a to be tested without cycles.
    const g2 = new Graph(
      [{ id: 'x', label: 'X' }, { id: 'y', label: 'Y' }],
      [{ id: 'xy', sourceNodeId: 'x', targetNodeId: 'y' }],
    )
    expect(g2.wouldCreateDuplicate('y', 'x')).toBe(false)
    // y→x would form a cycle (x→y exists), so we just verify no duplicate flag
    expect(graph.wouldCreateDuplicate('b', 'a')).toBe(false)
  })

  it('allows a new edge between different nodes', () => {
    const graph = buildGraph()

    expect(graph.wouldCreateDuplicate('a', 'c')).toBe(false)
  })

  it('rejects adding a duplicate edge', () => {
    const graph = buildGraph()

    expect(() => graph.addEdge('a', 'b')).toThrow(/already exists/)
    expect(graph.edges).toHaveLength(2)
  })
})

describe('Graph.replace', () => {
  it('replaces nodes and edges in place while preserving array references', () => {
    const graph = new Graph(
      [{ id: 'a', label: 'A' }],
      [],
    )
    const nodesRef = graph.nodes
    const edgesRef = graph.edges

    graph.replace(
      [
        { id: 'x', label: 'X', position: { x: 5, y: 10 } },
        { id: 'y', label: 'Y' },
      ],
      [{ id: 'xy', sourceNodeId: 'x', targetNodeId: 'y' }],
    )

    expect(graph.nodes).toBe(nodesRef)
    expect(graph.edges).toBe(edgesRef)
    expect(graph.nodes).toEqual([
      { id: 'x', label: 'X', position: { x: 5, y: 10 } },
      { id: 'y', label: 'Y' },
    ])
    expect(graph.edges).toEqual([{ id: 'xy', sourceNodeId: 'x', targetNodeId: 'y' }])
  })

  it('throws and leaves the graph unchanged on invalid data', () => {
    const graph = new Graph(
      [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
      ],
      [{ id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' }],
    )

    expect(() => graph.replace(
      [
        { id: 'x', label: 'X' },
        { id: 'y', label: 'Y' },
      ],
      [
        { id: 'xy', sourceNodeId: 'x', targetNodeId: 'y' },
        { id: 'yx', sourceNodeId: 'y', targetNodeId: 'x' },
      ],
    )).toThrow(/cycle/)

    expect(() => graph.replace(
      [{ id: 'x', label: 'X' }],
      [{ id: 'xm', sourceNodeId: 'x', targetNodeId: 'missing' }],
    )).toThrow(/unknown/)

    expect(graph.nodes.map(({ id }) => id)).toEqual(['a', 'b'])
    expect(graph.edges.map(({ id }) => id)).toEqual(['ab'])
  })
})

describe('nextUniqueLabel and GraphOptions', () => {
  it('generates incremental unique labels from any base string', () => {
    expect(nextUniqueLabel('New node', [])).toBe('New node')
    expect(nextUniqueLabel('New node', ['New node'])).toBe('New node 2')
    expect(nextUniqueLabel('Step', ['Step', 'Step 2', 'Step 4'])).toBe('Step 3')
  })

  it('uses custom defaultNodeLabel and normalizeNode in constructor, addNode, and replace', () => {
    interface CustomNode extends GraphNode {
      status: 'open' | 'done'
    }

    const graph = new Graph<CustomNode>(
      [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B', status: 'done' } as CustomNode,
      ],
      [],
      {
        defaultNodeLabel: 'New step',
        normalizeNode: (node) => ({
          ...node,
          status: (node as Partial<CustomNode>).status === 'done' ? 'done' : 'open',
        }),
      },
    )

    expect(graph.nodes).toEqual([
      { id: 'a', label: 'A', status: 'open' },
      { id: 'b', label: 'B', status: 'done' },
    ])

    const added1 = graph.addNode()
    const added2 = graph.addNode()
    expect(added1.label).toBe('New step')
    expect(added1.status).toBe('open')
    expect(added2.label).toBe('New step 2')
    expect(added2.status).toBe('open')

    const nodesRef = graph.nodes
    graph.replace(
      [
        { id: 'x', label: 'X' },
        { id: 'y', label: 'Y', status: 'done' } as CustomNode,
      ],
      [],
    )
    expect(graph.nodes).toBe(nodesRef)
    expect(graph.nodes).toEqual([
      { id: 'x', label: 'X', status: 'open' },
      { id: 'y', label: 'Y', status: 'done' },
    ])
  })
})
