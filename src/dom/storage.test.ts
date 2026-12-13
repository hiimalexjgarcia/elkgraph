import { describe, expect, it } from 'vitest'
import { Graph } from '../graph/graph'
import {
  LAYOUT_ALGORITHM_STORAGE_KEY,
  LAYOUT_DIRECTION_STORAGE_KEY,
  loadStoredGraph,
  loadStoredGraphData,
  readStoredLayoutAlgorithm,
  readStoredLayoutDirection,
  readStoredShortcutsVisible,
  saveStoredGraph,
  SHORTCUTS_VISIBLE_STORAGE_KEY,
  writeStoredLayoutAlgorithm,
  writeStoredLayoutDirection,
  writeStoredShortcutsVisible,
  type StorageLike,
} from './storage'

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const store = new Map(Object.entries(initial))
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value)
    },
  }
}

describe('graph storage persistence', () => {
  it('round-trips a graph with node positions and extra properties', () => {
    const storage = createMemoryStorage()
    const source = new Graph(
      [
        { id: 'a', label: 'Start', position: { x: 10, y: 20 }, completed: true } as never,
        { id: 'b', label: 'Finish' },
      ],
      [{ id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' }],
    )

    expect(saveStoredGraph('my-graph', source, storage)).toBe(true)

    const loadedData = loadStoredGraphData('my-graph', storage)
    expect(loadedData).toEqual({
      version: 1,
      nodes: [
        { id: 'a', label: 'Start', position: { x: 10, y: 20 }, completed: true },
        { id: 'b', label: 'Finish' },
      ],
      edges: [{ id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' }],
    })

    const restored = loadStoredGraph(
      'my-graph',
      (nodes, edges) => new Graph(nodes, edges),
      () => new Graph([{ id: 'fallback', label: 'Fallback' }], []),
      storage,
    )
    expect(restored.nodes).toEqual(loadedData?.nodes)
    expect(restored.edges).toEqual(loadedData?.edges)
  })

  it('falls back when storage is empty, invalid JSON, or fails DAG validation', () => {
    const fallbackGraph = () => new Graph([{ id: 'fallback', label: 'Fallback' }], [])

    expect(loadStoredGraph('k', (n, e) => new Graph(n, e), fallbackGraph, createMemoryStorage()).nodes[0].id)
      .toBe('fallback')

    const badJson = createMemoryStorage({ k: '{not-json' })
    expect(loadStoredGraphData('k', badJson)).toBeUndefined()
    expect(loadStoredGraph('k', (n, e) => new Graph(n, e), fallbackGraph, badJson).nodes[0].id)
      .toBe('fallback')

    const cyclic = createMemoryStorage({
      k: JSON.stringify({
        version: 1,
        nodes: [
          { id: 'a', label: 'A' },
          { id: 'b', label: 'B' },
        ],
        edges: [
          { id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' },
          { id: 'ba', sourceNodeId: 'b', targetNodeId: 'a' },
        ],
      }),
    })
    expect(loadStoredGraphData('k', cyclic)).toBeUndefined()
    expect(loadStoredGraph('k', (n, e) => new Graph(n, e), fallbackGraph, cyclic).nodes[0].id)
      .toBe('fallback')
  })

  it('falls back when createGraph throws', () => {
    const storage = createMemoryStorage()
    saveStoredGraph('k', new Graph([{ id: 'a', label: 'A' }], []), storage)

    const result = loadStoredGraph(
      'k',
      () => {
        throw new Error('Construction failure')
      },
      () => new Graph([{ id: 'fallback', label: 'Fallback' }], []),
      storage,
    )
    expect(result.nodes[0].id).toBe('fallback')
  })

  it('handles storage errors and unavailable storage gracefully', () => {
    const failingStorage: StorageLike = {
      getItem: () => {
        throw new Error('SecurityError')
      },
      setItem: () => {
        throw new Error('QuotaExceededError')
      },
    }
    const graph = new Graph([{ id: 'a', label: 'A' }], [])

    expect(saveStoredGraph('k', graph, failingStorage)).toBe(false)
    expect(loadStoredGraphData('k', failingStorage)).toBeUndefined()
    expect(loadStoredGraphData('k')).toBeUndefined()
    expect(
      loadStoredGraph('k', (n, e) => new Graph(n, e), () => graph, failingStorage),
    ).toBe(graph)
  })
})

describe('layout and UI preferences', () => {
  it('round-trips valid layout directions, algorithms, and shortcuts visibility', () => {
    const storage = createMemoryStorage()

    writeStoredLayoutDirection('RIGHT', storage)
    writeStoredLayoutAlgorithm('stress', storage)
    writeStoredShortcutsVisible(false, storage)

    expect(storage.getItem(LAYOUT_DIRECTION_STORAGE_KEY)).toBe('RIGHT')
    expect(storage.getItem(LAYOUT_ALGORITHM_STORAGE_KEY)).toBe('stress')
    expect(storage.getItem(SHORTCUTS_VISIBLE_STORAGE_KEY)).toBe('false')
    expect(readStoredLayoutDirection(storage)).toBe('RIGHT')
    expect(readStoredLayoutAlgorithm(storage)).toBe('stress')
    expect(readStoredShortcutsVisible(storage)).toBe(false)

    writeStoredShortcutsVisible(true, storage)
    expect(readStoredShortcutsVisible(storage)).toBe(true)
  })

  it('returns undefined for missing or invalid stored values', () => {
    const empty = createMemoryStorage()
    expect(readStoredLayoutDirection(empty)).toBeUndefined()
    expect(readStoredLayoutAlgorithm(empty)).toBeUndefined()
    expect(readStoredShortcutsVisible(empty)).toBeUndefined()

    const invalid = createMemoryStorage({
      [LAYOUT_DIRECTION_STORAGE_KEY]: 'DIAGONAL',
      [LAYOUT_ALGORITHM_STORAGE_KEY]: 'unknown',
      [SHORTCUTS_VISIBLE_STORAGE_KEY]: 'maybe',
    })
    expect(readStoredLayoutDirection(invalid)).toBeUndefined()
    expect(readStoredLayoutAlgorithm(invalid)).toBeUndefined()
    expect(readStoredShortcutsVisible(invalid)).toBeUndefined()
  })

  it('handles storage errors and unavailable storage gracefully', () => {
    const failingStorage: StorageLike = {
      getItem: () => {
        throw new Error('SecurityError')
      },
      setItem: () => {
        throw new Error('QuotaExceededError')
      },
    }

    expect(() => writeStoredLayoutDirection('UP', failingStorage)).not.toThrow()
    expect(() => writeStoredLayoutAlgorithm('mrtree', failingStorage)).not.toThrow()
    expect(() => writeStoredShortcutsVisible(true, failingStorage)).not.toThrow()
    expect(readStoredLayoutDirection(failingStorage)).toBeUndefined()
    expect(readStoredLayoutAlgorithm(failingStorage)).toBeUndefined()
    expect(readStoredShortcutsVisible(failingStorage)).toBeUndefined()
    expect(readStoredLayoutDirection()).toBeUndefined()
    expect(readStoredLayoutAlgorithm()).toBeUndefined()
    expect(readStoredShortcutsVisible()).toBeUndefined()
  })
})
