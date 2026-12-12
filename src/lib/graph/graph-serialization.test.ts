import { describe, expect, it } from 'vitest'
import { Graph } from './graph'
import {
  exportGraphJson,
  GRAPH_FORMAT_VERSION,
  parseGraphData,
  parseGraphJson,
  serializeGraph,
} from './graph-serialization'

describe('serializeGraph and exportGraphJson', () => {
  it('produces versioned output preserving positions and extra node properties', () => {
    const graph = new Graph(
      [
        { id: 'a', label: 'Plan', position: { x: 10, y: 20 } },
        { id: 'b', label: 'Ship' },
      ],
      [{ id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' }],
    )
    ;(graph.nodes[0] as { completed?: boolean }).completed = true

    const serialized = serializeGraph(graph)
    expect(serialized.version).toBe(GRAPH_FORMAT_VERSION)
    expect(serialized.nodes).toEqual([
      { id: 'a', label: 'Plan', position: { x: 10, y: 20 }, completed: true },
      { id: 'b', label: 'Ship' },
    ])
    expect('position' in serialized.nodes[1]).toBe(false)
    expect(serialized.edges).toEqual([{ id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' }])

    const parsed = JSON.parse(exportGraphJson(graph))
    expect(parsed).toEqual(serialized)
  })

  it('returns defensive clones and strips dangerous keys', () => {
    const rawNode = JSON.parse(
      '{"id":"a","label":"Task","position":{"x":1,"y":2,"extra":9},"__proto__":{"polluted":true},"meta":{"constructor":"bad","ok":1}}',
    )
    const graph = new Graph([rawNode], [])
    const serialized = serializeGraph(graph)

    expect(serialized.nodes[0].position).toEqual({ x: 1, y: 2 })
    expect(Object.prototype.hasOwnProperty.call(serialized.nodes[0], '__proto__')).toBe(false)
    expect(serialized.nodes[0].meta).toEqual({ ok: 1 })
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined()

    serialized.nodes[0].label = 'Mutated'
    expect(graph.nodes[0].label).toBe('Task')
  })
})

describe('parseGraphJson and parseGraphData', () => {
  it('round-trips an exported graph', () => {
    const graph = new Graph(
      [
        { id: 'a', label: 'Task A', position: { x: 15, y: 25 } },
        { id: 'b', label: 'Task B' },
      ],
      [{ id: 'e1', sourceNodeId: 'a', targetNodeId: 'b' }],
    )
    ;(graph.nodes[0] as { completed?: boolean }).completed = true

    const result = parseGraphJson(exportGraphJson(graph))
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.data).toEqual(serializeGraph(graph))
    }
  })

  it('accepts legacy unversioned payloads and empty graphs', () => {
    const legacy = parseGraphData({
      nodes: [{ id: 'n1', label: 'Only task' }],
      edges: [],
    })
    expect(legacy).toEqual({
      ok: true,
      data: {
        version: GRAPH_FORMAT_VERSION,
        nodes: [{ id: 'n1', label: 'Only task' }],
        edges: [],
      },
    })

    const empty = parseGraphJson('{"version":1,"nodes":[],"edges":[]}')
    expect(empty).toEqual({
      ok: true,
      data: {
        version: GRAPH_FORMAT_VERSION,
        nodes: [],
        edges: [],
      },
    })
  })

  it('generates unique edge IDs when omitted', () => {
    const result = parseGraphData({
      nodes: [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
        { id: 'c', label: 'C' },
      ],
      edges: [
        { sourceNodeId: 'a', targetNodeId: 'b' },
        { sourceNodeId: 'b', targetNodeId: 'c' },
      ],
    })

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.data.edges).toHaveLength(2)
      expect(result.data.edges[0].id).toBeTruthy()
      expect(result.data.edges[1].id).toBeTruthy()
      expect(result.data.edges[0].id).not.toBe(result.data.edges[1].id)
    }
  })

  it('rejects empty text, syntax errors, non-object roots, and unsupported versions', () => {
    expect(parseGraphJson('   ').ok).toBe(false)
    expect(parseGraphJson('{not json').ok).toBe(false)
    expect(parseGraphJson('[]').ok).toBe(false)
    expect(parseGraphJson('"hello"').ok).toBe(false)
    expect(parseGraphJson('null').ok).toBe(false)
    expect(parseGraphData({ version: 2, nodes: [], edges: [] }).ok).toBe(false)
    expect(parseGraphData({ version: '1', nodes: [], edges: [] }).ok).toBe(false)
    expect(parseGraphData({ nodes: [] }).ok).toBe(false)
    expect(parseGraphData({ edges: [] }).ok).toBe(false)
  })

  it('rejects invalid nodes', () => {
    expect(parseGraphData({ nodes: [null], edges: [] }).ok).toBe(false)
    expect(parseGraphData({ nodes: [{ id: '', label: 'A' }], edges: [] }).ok).toBe(false)
    expect(parseGraphData({ nodes: [{ id: '   ', label: 'A' }], edges: [] }).ok).toBe(false)
    expect(parseGraphData({ nodes: [{ id: 123, label: 'A' }], edges: [] }).ok).toBe(false)
    expect(parseGraphData({
      nodes: [
        { id: 'a', label: 'A' },
        { id: 'a', label: 'Duplicate' },
      ],
      edges: [],
    }).ok).toBe(false)
    expect(parseGraphData({ nodes: [{ id: 'a' }], edges: [] }).ok).toBe(false)
    expect(parseGraphData({ nodes: [{ id: 'a', label: 42 }], edges: [] }).ok).toBe(false)
    expect(parseGraphData({ nodes: [{ id: 'a', label: 'A', position: { x: 1 } }], edges: [] }).ok).toBe(false)
    expect(parseGraphData({ nodes: [{ id: 'a', label: 'A', position: { x: Number.NaN, y: 2 } }], edges: [] }).ok).toBe(false)
    expect(parseGraphData({ nodes: [{ id: 'a', label: 'A', position: { x: '1', y: 2 } }], edges: [] }).ok).toBe(false)
    expect(parseGraphData({ nodes: [{ id: 'a', label: 'A', position: [1, 2] }], edges: [] }).ok).toBe(false)
  })

  it('rejects invalid edges, self-loops, duplicates, and cycles', () => {
    const baseNodes = [
      { id: 'a', label: 'A' },
      { id: 'b', label: 'B' },
      { id: 'c', label: 'C' },
    ]

    expect(parseGraphData({ nodes: baseNodes, edges: ['bad'] }).ok).toBe(false)
    expect(parseGraphData({
      nodes: baseNodes,
      edges: [{ id: '', sourceNodeId: 'a', targetNodeId: 'b' }],
    }).ok).toBe(false)
    expect(parseGraphData({
      nodes: baseNodes,
      edges: [
        { id: 'e1', sourceNodeId: 'a', targetNodeId: 'b' },
        { id: 'e1', sourceNodeId: 'b', targetNodeId: 'c' },
      ],
    }).ok).toBe(false)
    expect(parseGraphData({
      nodes: baseNodes,
      edges: [{ id: 'e1', sourceNodeId: 'missing', targetNodeId: 'b' }],
    }).ok).toBe(false)
    expect(parseGraphData({
      nodes: baseNodes,
      edges: [{ id: 'e1', sourceNodeId: 'a', targetNodeId: 'missing' }],
    }).ok).toBe(false)
    expect(parseGraphData({
      nodes: baseNodes,
      edges: [{ id: 'e1', sourceNodeId: 'a', targetNodeId: 'a' }],
    }).ok).toBe(false)
    expect(parseGraphData({
      nodes: baseNodes,
      edges: [
        { id: 'e1', sourceNodeId: 'a', targetNodeId: 'b' },
        { id: 'e2', sourceNodeId: 'a', targetNodeId: 'b' },
      ],
    }).ok).toBe(false)
    expect(parseGraphData({
      nodes: baseNodes,
      edges: [
        { id: 'e1', sourceNodeId: 'a', targetNodeId: 'b' },
        { id: 'e2', sourceNodeId: 'b', targetNodeId: 'a' },
      ],
    }).ok).toBe(false)
    expect(parseGraphData({
      nodes: baseNodes,
      edges: [
        { id: 'e1', sourceNodeId: 'a', targetNodeId: 'b' },
        { id: 'e2', sourceNodeId: 'b', targetNodeId: 'c' },
        { id: 'e3', sourceNodeId: 'c', targetNodeId: 'a' },
      ],
    }).ok).toBe(false)
  })

  it('strips prototype-polluting keys from imported nodes and nested values', () => {
    const text = '{"version":1,"nodes":[{"id":"a","label":"A","position":{"x":5,"y":6,"bad":true},"__proto__":{"polluted":true},"constructor":"bad","nested":{"prototype":{"x":1},"tags":[{"__proto__":{"evil":true},"name":"tag"}]}}],"edges":[]}'
    const result = parseGraphJson(text)

    expect(result.ok).toBe(true)
    if (result.ok) {
      const node = result.data.nodes[0]
      expect(node.position).toEqual({ x: 5, y: 6 })
      expect(Object.prototype.hasOwnProperty.call(node, '__proto__')).toBe(false)
      expect(Object.prototype.hasOwnProperty.call(node, 'constructor')).toBe(false)
      expect(node.nested).toEqual({ tags: [{ name: 'tag' }] })
      expect(({} as { polluted?: boolean }).polluted).toBeUndefined()
      expect(({} as { evil?: boolean }).evil).toBeUndefined()
    }
  })
})
