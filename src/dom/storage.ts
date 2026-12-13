import type { Graph, GraphEdge, GraphNode } from '../graph/graph'
import { exportGraphJson, parseGraphJson, type SerializedGraph } from '../graph/graph-serialization'
import type { LayoutAlgorithm, LayoutDirection } from '../layout/elk-layout'

export const LAYOUT_DIRECTION_STORAGE_KEY = 'graph-layout-direction'
export const LAYOUT_ALGORITHM_STORAGE_KEY = 'graph-layout-algorithm'
export const SHORTCUTS_VISIBLE_STORAGE_KEY = 'graph-shortcuts-visible'

export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

const layoutDirections = new Set<LayoutDirection>(['DOWN', 'RIGHT', 'UP', 'LEFT'])
const layoutAlgorithms = new Set<LayoutAlgorithm>(['layered', 'stress', 'force', 'radial', 'mrtree', 'box'])

export function resolveStorage(storage?: StorageLike): StorageLike | undefined {
  if (storage !== undefined) {
    return storage
  }
  try {
    return typeof globalThis.localStorage !== 'undefined' ? globalThis.localStorage : undefined
  } catch {
    return undefined
  }
}

function readStoredValue<T extends string>(
  key: string,
  allowed: ReadonlySet<T>,
  storage?: StorageLike,
): T | undefined {
  const target = resolveStorage(storage)
  if (!target) {
    return undefined
  }
  try {
    const value = target.getItem(key)
    return value !== null && allowed.has(value as T) ? (value as T) : undefined
  } catch {
    return undefined
  }
}

function writeStoredValue(key: string, value: string, storage?: StorageLike): void {
  const target = resolveStorage(storage)
  if (!target) {
    return
  }
  try {
    target.setItem(key, value)
  } catch {
    // Ignore restricted or full storage.
  }
}

/**
 * Read and validate a persisted graph payload from storage. Returns `undefined`
 * when storage is unavailable, empty, unreadable, or fails DAG validation.
 */
export function loadStoredGraphData(
  storageKey: string,
  storage?: StorageLike,
): SerializedGraph | undefined {
  const target = resolveStorage(storage)
  if (!target) {
    return undefined
  }
  try {
    const raw = target.getItem(storageKey)
    if (!raw) {
      return undefined
    }
    const result = parseGraphJson(raw)
    return result.ok ? result.data : undefined
  } catch {
    return undefined
  }
}

/**
 * Load a persisted graph using `createGraph`, falling back to `fallback()` when
 * no valid graph is stored or construction fails.
 */
export function loadStoredGraph<TGraph extends Graph>(
  storageKey: string,
  createGraph: (nodes: GraphNode[], edges: GraphEdge[]) => TGraph,
  fallback: () => TGraph,
  storage?: StorageLike,
): TGraph {
  const data = loadStoredGraphData(storageKey, storage)
  if (!data) {
    return fallback()
  }
  try {
    return createGraph(data.nodes, data.edges)
  } catch {
    return fallback()
  }
}

/**
 * Serialize and persist a graph to storage. Returns `true` if written, or
 * `false` when storage is unavailable or throws.
 */
export function saveStoredGraph(
  storageKey: string,
  graph: Graph,
  storage?: StorageLike,
): boolean {
  const target = resolveStorage(storage)
  if (!target) {
    return false
  }
  try {
    target.setItem(storageKey, exportGraphJson(graph))
    return true
  } catch {
    return false
  }
}

/** Read a validated layout direction preference from storage. */
export function readStoredLayoutDirection(storage?: StorageLike): LayoutDirection | undefined {
  return readStoredValue(LAYOUT_DIRECTION_STORAGE_KEY, layoutDirections, storage)
}

/** Persist the layout direction preference to storage. */
export function writeStoredLayoutDirection(direction: LayoutDirection, storage?: StorageLike): void {
  writeStoredValue(LAYOUT_DIRECTION_STORAGE_KEY, direction, storage)
}

/** Read a validated layout algorithm preference from storage. */
export function readStoredLayoutAlgorithm(storage?: StorageLike): LayoutAlgorithm | undefined {
  return readStoredValue(LAYOUT_ALGORITHM_STORAGE_KEY, layoutAlgorithms, storage)
}

/** Persist the layout algorithm preference to storage. */
export function writeStoredLayoutAlgorithm(algorithm: LayoutAlgorithm, storage?: StorageLike): void {
  writeStoredValue(LAYOUT_ALGORITHM_STORAGE_KEY, algorithm, storage)
}

/** Read the shortcuts panel visibility preference from storage. */
export function readStoredShortcutsVisible(storage?: StorageLike): boolean | undefined {
  const value = readStoredValue(SHORTCUTS_VISIBLE_STORAGE_KEY, new Set(['true', 'false']), storage)
  if (value === undefined) {
    return undefined
  }
  return value === 'true'
}

/** Persist the shortcuts panel visibility preference to storage. */
export function writeStoredShortcutsVisible(visible: boolean, storage?: StorageLike): void {
  writeStoredValue(SHORTCUTS_VISIBLE_STORAGE_KEY, String(visible), storage)
}
