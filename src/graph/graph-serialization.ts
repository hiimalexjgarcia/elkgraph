import type { Graph, GraphEdge, GraphNode, GraphPosition } from './graph'

export const GRAPH_FORMAT_VERSION = 1

export type SerializedGraphNode = GraphNode & Record<string, unknown>

export interface SerializedGraph {
  version: typeof GRAPH_FORMAT_VERSION
  nodes: SerializedGraphNode[]
  edges: GraphEdge[]
}

export type GraphImportResult =
  | { ok: true; data: SerializedGraph }
  | { ok: false; error: string }

const dangerousKeys = new Set(['__proto__', 'prototype', 'constructor'])

export function isDangerousKey(key: string): boolean {
  return dangerousKeys.has(key)
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false
  }
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

export function sanitizePosition(value: unknown): GraphPosition | undefined {
  if (!isPlainObject(value)) {
    return undefined
  }
  const { x, y } = value
  if (typeof x === 'number' && Number.isFinite(x) && typeof y === 'number' && Number.isFinite(y)) {
    return { x, y }
  }
  return undefined
}

function sanitizeExtraValue(value: unknown, seen: WeakSet<object>): unknown {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return value
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined
  }
  if (typeof value !== 'object') {
    return undefined
  }
  if (seen.has(value)) {
    return undefined
  }

  seen.add(value)
  try {
    if (Array.isArray(value)) {
      return value.map((item) => sanitizeExtraValue(item, seen)).filter((item) => item !== undefined)
    }
    if (!isPlainObject(value)) {
      return undefined
    }
    const sanitized: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value)) {
      if (dangerousKeys.has(key)) {
        continue
      }
      const next = sanitizeExtraValue(entry, seen)
      if (next !== undefined) {
        sanitized[key] = next
      }
    }
    return sanitized
  } finally {
    seen.delete(value)
  }
}

function sanitizeNode(raw: Record<string, unknown>, id: string, label: string, position?: GraphPosition): SerializedGraphNode {
  const node: SerializedGraphNode = { id, label }
  if (position) {
    node.position = position
  }
  const seen = new WeakSet<object>()
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'id' || key === 'label' || key === 'position' || dangerousKeys.has(key)) {
      continue
    }
    const sanitized = sanitizeExtraValue(value, seen)
    if (sanitized !== undefined) {
      node[key] = sanitized
    }
  }
  return node
}

function hasCycle(nodes: readonly GraphNode[], edges: readonly GraphEdge[]): boolean {
  const inDegree = new Map<string, number>()
  const adjacency = new Map<string, string[]>()

  for (const node of nodes) {
    inDegree.set(node.id, 0)
    adjacency.set(node.id, [])
  }

  for (const edge of edges) {
    inDegree.set(edge.targetNodeId, (inDegree.get(edge.targetNodeId) ?? 0) + 1)
    adjacency.get(edge.sourceNodeId)?.push(edge.targetNodeId)
  }

  const queue: string[] = []
  for (const [id, degree] of inDegree) {
    if (degree === 0) {
      queue.push(id)
    }
  }

  let head = 0
  while (head < queue.length) {
    const current = queue[head++]
    for (const neighbor of adjacency.get(current) ?? []) {
      const next = (inDegree.get(neighbor) ?? 0) - 1
      inDegree.set(neighbor, next)
      if (next === 0) {
        queue.push(neighbor)
      }
    }
  }

  return head !== nodes.length
}

/**
 * Produce a versioned, sanitized snapshot of a graph suitable for JSON export.
 * Preserves node positions and extra own properties (such as custom domain properties).
 */
export function serializeGraph(graph: Graph): SerializedGraph {
  const nodes = graph.nodes.map((node) => {
    const raw = node as unknown as Record<string, unknown>
    const position = sanitizePosition(node.position)
    return sanitizeNode(raw, node.id, node.label, position)
  })
  const edges = graph.edges.map(({ id, sourceNodeId, targetNodeId }) => ({
    id,
    sourceNodeId,
    targetNodeId,
  }))
  return {
    version: GRAPH_FORMAT_VERSION,
    nodes,
    edges,
  }
}

/** Serialize a graph as formatted JSON for export and persistence. */
export function exportGraphJson(graph: Graph): string {
  return JSON.stringify(serializeGraph(graph), null, 2)
}

/** Validate parsed JSON data and normalize it into a `SerializedGraph`. */
export function parseGraphData(value: unknown): GraphImportResult {
  if (!isPlainObject(value)) {
    return { ok: false, error: 'Graph data must be a JSON object.' }
  }

  if (value.version !== undefined && value.version !== GRAPH_FORMAT_VERSION) {
    return { ok: false, error: `Unsupported graph format version (${String(value.version)}).` }
  }

  if (!Array.isArray(value.nodes) || !Array.isArray(value.edges)) {
    return { ok: false, error: 'Graph JSON must contain "nodes" and "edges" arrays.' }
  }

  const seenNodeIds = new Set<string>()
  const nodes: SerializedGraphNode[] = []

  for (let index = 0; index < value.nodes.length; index += 1) {
    const rawNode = value.nodes[index]
    if (!isPlainObject(rawNode)) {
      return { ok: false, error: `Node at index ${index} must be an object.` }
    }

    const { id, label } = rawNode
    if (typeof id !== 'string' || id.trim().length === 0) {
      return { ok: false, error: `Node at index ${index} must have a non-empty string "id".` }
    }
    if (seenNodeIds.has(id)) {
      return { ok: false, error: `Duplicate node id "${id}".` }
    }
    if (typeof label !== 'string') {
      return { ok: false, error: `Node "${id}" must have a string "label".` }
    }

    let position: GraphPosition | undefined
    if (rawNode.position !== undefined) {
      position = sanitizePosition(rawNode.position)
      if (!position) {
        return { ok: false, error: `Node "${id}" has an invalid "position".` }
      }
    }

    seenNodeIds.add(id)
    nodes.push(sanitizeNode(rawNode, id, label, position))
  }

  const seenEdgeIds = new Set<string>()
  const seenEdgePairs = new Set<string>()
  const edges: GraphEdge[] = []

  for (let index = 0; index < value.edges.length; index += 1) {
    const rawEdge = value.edges[index]
    if (!isPlainObject(rawEdge)) {
      return { ok: false, error: `Edge at index ${index} must be an object.` }
    }

    const { sourceNodeId, targetNodeId } = rawEdge
    if (typeof sourceNodeId !== 'string' || sourceNodeId.trim().length === 0) {
      return { ok: false, error: `Edge at index ${index} must have a non-empty string "sourceNodeId".` }
    }
    if (typeof targetNodeId !== 'string' || targetNodeId.trim().length === 0) {
      return { ok: false, error: `Edge at index ${index} must have a non-empty string "targetNodeId".` }
    }

    let id: string
    if (rawEdge.id === undefined) {
      id = crypto.randomUUID()
      while (seenEdgeIds.has(id)) {
        id = crypto.randomUUID()
      }
    } else if (typeof rawEdge.id === 'string' && rawEdge.id.trim().length > 0) {
      id = rawEdge.id
    } else {
      return { ok: false, error: `Edge at index ${index} must have a non-empty string "id".` }
    }

    if (seenEdgeIds.has(id)) {
      return { ok: false, error: `Duplicate edge id "${id}".` }
    }
    if (!seenNodeIds.has(sourceNodeId)) {
      return { ok: false, error: `Edge "${id}" references unknown sourceNodeId "${sourceNodeId}".` }
    }
    if (!seenNodeIds.has(targetNodeId)) {
      return { ok: false, error: `Edge "${id}" references unknown targetNodeId "${targetNodeId}".` }
    }
    if (sourceNodeId === targetNodeId) {
      return { ok: false, error: `Edge "${id}" cannot connect node "${sourceNodeId}" to itself.` }
    }

    const pairKey = JSON.stringify([sourceNodeId, targetNodeId])
    if (seenEdgePairs.has(pairKey)) {
      return { ok: false, error: `Duplicate edge from "${sourceNodeId}" to "${targetNodeId}".` }
    }

    seenEdgeIds.add(id)
    seenEdgePairs.add(pairKey)
    edges.push({ id, sourceNodeId, targetNodeId })
  }

  if (hasCycle(nodes, edges)) {
    return { ok: false, error: 'Graph contains a cycle, which is not allowed.' }
  }

  return {
    ok: true,
    data: {
      version: GRAPH_FORMAT_VERSION,
      nodes,
      edges,
    },
  }
}

/** Parse and validate a graph JSON string. */
export function parseGraphJson(text: string): GraphImportResult {
  if (text.trim().length === 0) {
    return { ok: false, error: 'Graph JSON is empty.' }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, error: 'Invalid JSON syntax.' }
  }

  return parseGraphData(parsed)
}
