import type { Graph, GraphEdge, GraphNode } from '../graph/graph'
import { exportGraphJson, parseGraphJson, type SerializedGraph } from '../graph/graph-serialization'
import { resolveStorage, type StorageLike } from './layout-preferences'

export type { StorageLike }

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
