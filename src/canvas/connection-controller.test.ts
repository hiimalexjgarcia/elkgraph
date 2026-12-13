import { describe, expect, it } from 'vitest'
import { Graph } from '../graph/graph'
import { classifyConnectionDrop, connectNodes } from './connection-controller'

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