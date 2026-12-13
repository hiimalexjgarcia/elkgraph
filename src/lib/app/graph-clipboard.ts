import type { Graph, GraphEdge, GraphNode, GraphPosition } from '../graph/graph'

/** Node payload copied to the clipboard. Extra own properties are preserved. */
export type ClipboardFragmentNode = GraphNode & Record<string, unknown>

/** Edges only need endpoints; new IDs are generated on paste. */
export type ClipboardFragmentEdge = Pick<GraphEdge, 'sourceNodeId' | 'targetNodeId'>

export type ClipboardFragmentKind = 'copy' | 'cut'

export interface GraphFragment {
  version: 1
  kind: ClipboardFragmentKind
  nodes: ClipboardFragmentNode[]
  edges: ClipboardFragmentEdge[]
  /** Temporary bridge edges added when cutting middle nodes, cleaned up on standalone paste. */
  bridgeEdges?: ClipboardFragmentEdge[]
}

/** Versioned envelope written to the system clipboard. */
export interface ClipboardEnvelope {
  elkgraph: 1
  fragment: GraphFragment
  writtenAt?: number
}

export interface PasteResult {
  /** IDs of the newly created nodes, in fragment order. */
  nodeIds: string[]
  /** Edges that could not be restored (missing endpoint, duplicate or cycle). */
  skippedEdges: number
}

export interface PasteOptions {
  /** Anchor canvas position for the pasted fragment's top-left (overrides copyOffset). */
  position?: GraphPosition
  /** Cascade step multiplier for repeated copy pastes (defaults to 1). */
  offsetStep?: number
  /** Optional hook called on each newly created node after cloning properties. */
  transformNode?: (node: GraphNode, kind: ClipboardFragmentKind) => void
}

export interface ClipboardSummary {
  count: number
  firstLabel: string
  kind: ClipboardFragmentKind
}

export type ClipboardWriter = (text: string) => Promise<boolean | void>

const clipboardVersion = 1
const envelopeKey = 'elkgraph'
/** Canvas-space offset applied when a copied node is pasted. */
const copyOffset = 40
const dangerousKeys = new Set(['__proto__', 'prototype', 'constructor'])

function clone<T>(value: T): T {
  return structuredClone(value)
}

function defaultWriteText(text: string): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
    return Promise.resolve(false)
  }
  return navigator.clipboard.writeText(text).then(
    () => true,
    // System clipboard access is best-effort; the in-memory clipboard is
    // authoritative for same-tab copy/paste.
    () => false,
  )
}

function sanitizePosition(value: unknown): GraphPosition | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined
  }
  const { x, y } = value as Record<string, unknown>
  return typeof x === 'number' && Number.isFinite(x)
    && typeof y === 'number' && Number.isFinite(y)
    ? { x, y }
    : undefined
}

function isFragmentNode(value: unknown): value is ClipboardFragmentNode {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const candidate = value as Record<string, unknown>
  return typeof candidate.id === 'string' && typeof candidate.label === 'string'
}

function isFragmentEdge(value: unknown): value is ClipboardFragmentEdge {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const candidate = value as Record<string, unknown>
  return typeof candidate.sourceNodeId === 'string' && typeof candidate.targetNodeId === 'string'
}

/**
 * Copy only the supported, JSON-safe fields and drop prototype-polluting keys
 * from clipboard-controlled data.
 */
function sanitizeFragmentNode(node: ClipboardFragmentNode): ClipboardFragmentNode {
  const result: ClipboardFragmentNode = { id: node.id, label: node.label }
  const position = sanitizePosition(node.position)
  if (position) {
    result.position = position
  }
  for (const [key, value] of Object.entries(node)) {
    if (key === 'id' || key === 'label' || key === 'position' || dangerousKeys.has(key)) {
      continue
    }
    result[key] = value
  }
  return result
}

function uniqueCopyLabel(label: string, existing: Set<string>): string {
  if (!existing.has(label)) {
    return label
  }

  const base = label.replace(/ \(copy(?: \d+)?\)$/, '')
  let candidate = `${base} (copy)`
  let index = 2
  while (existing.has(candidate)) {
    candidate = `${base} (copy ${index})`
    index += 1
  }
  return candidate
}

/**
 * Build a clipboard fragment.
 *
 * - `copy` captures the nodes and only edges whose endpoints are both inside
 *   the selection, so duplicating a node does not duplicate external edges.
 * - `cut` also captures incident edges, so pasting restores the node in the
 *   flow when the neighbouring nodes still exist.
 */
export function createFragment(
  graph: Graph,
  nodeIds: readonly string[],
  kind: ClipboardFragmentKind,
): GraphFragment | undefined {
  const ids = new Set(nodeIds)
  const nodes = graph.nodes
    .filter((node) => ids.has(node.id))
    .map((node) => clone(node) as ClipboardFragmentNode)
  if (nodes.length === 0) {
    return undefined
  }

  const edges = graph.edges
    .filter((edge) => kind === 'cut'
      ? ids.has(edge.sourceNodeId) || ids.has(edge.targetNodeId)
      : ids.has(edge.sourceNodeId) && ids.has(edge.targetNodeId))
    .map(({ sourceNodeId, targetNodeId }) => ({ sourceNodeId, targetNodeId }))

  return { version: clipboardVersion, kind, nodes, edges }
}

export function serializeFragment(fragment: GraphFragment, writtenAt?: number): string {
  const envelope: ClipboardEnvelope = {
    [envelopeKey]: clipboardVersion,
    fragment,
    ...(writtenAt !== undefined ? { writtenAt } : {}),
  }
  return JSON.stringify(envelope)
}

interface ParsedEnvelope {
  fragment: GraphFragment
  writtenAt?: number
}

function parseClipboardEnvelope(text: string): ParsedEnvelope | undefined {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return undefined
  }

  if (typeof parsed !== 'object' || parsed === null) {
    return undefined
  }

  const envelope = parsed as { elkgraph?: unknown; fragment?: unknown; writtenAt?: unknown }
  if (envelope.elkgraph !== clipboardVersion || typeof envelope.fragment !== 'object' || envelope.fragment === null) {
    return undefined
  }

  const fragment = envelope.fragment as Partial<GraphFragment>
  if (fragment.version !== clipboardVersion
    || (fragment.kind !== 'copy' && fragment.kind !== 'cut')
    || !Array.isArray(fragment.nodes)
    || !Array.isArray(fragment.edges)) {
    return undefined
  }

  const nodes = fragment.nodes.filter(isFragmentNode).map(sanitizeFragmentNode)
  if (nodes.length === 0) {
    return undefined
  }
  const edges = fragment.edges.filter(isFragmentEdge).map(({ sourceNodeId, targetNodeId }) => ({
    sourceNodeId,
    targetNodeId,
  }))
  const bridgeEdges = Array.isArray(fragment.bridgeEdges)
    ? fragment.bridgeEdges.filter(isFragmentEdge).map(({ sourceNodeId, targetNodeId }) => ({
      sourceNodeId,
      targetNodeId,
    }))
    : undefined
  const writtenAt = typeof envelope.writtenAt === 'number' && Number.isFinite(envelope.writtenAt)
    ? envelope.writtenAt
    : undefined

  return {
    fragment: {
      version: clipboardVersion,
      kind: fragment.kind,
      nodes,
      edges,
      ...(bridgeEdges && bridgeEdges.length > 0 ? { bridgeEdges } : {}),
    },
    writtenAt,
  }
}

/** Parse our versioned envelope, returning undefined for unrelated text. */
export function parseClipboardText(text: string): GraphFragment | undefined {
  return parseClipboardEnvelope(text)?.fragment
}

function addFragmentNodes(
  graph: Graph,
  fragment: GraphFragment,
  includePosition: boolean,
  options: PasteOptions = {},
): { idMap: Map<string, string>; nodeIds: string[] } {
  const idMap = new Map<string, string>()
  const nodeIds: string[] = []
  const labels = new Set(graph.nodes.map((node) => node.label))
  const anchor = options.position
  let minX = 0
  let minY = 0
  if (anchor) {
    const positioned = fragment.nodes
      .map((node) => node.position)
      .filter((pos): pos is GraphPosition => pos !== undefined)
    if (positioned.length > 0) {
      minX = Math.min(...positioned.map((pos) => pos.x))
      minY = Math.min(...positioned.map((pos) => pos.y))
    }
  }

  for (const source of fragment.nodes) {
    let position: GraphPosition | undefined
    if (anchor) {
      position = source.position
        ? {
          x: source.position.x + (anchor.x - minX),
          y: source.position.y + (anchor.y - minY),
        }
        : { x: anchor.x, y: anchor.y }
    } else if (includePosition && source.position) {
      const offset = fragment.kind === 'copy' ? copyOffset * (options.offsetStep ?? 1) : 0
      position = {
        x: source.position.x + offset,
        y: source.position.y + offset,
      }
    }

    const node = graph.addNode(position)
    const data = clone(source)
    node.label = uniqueCopyLabel(data.label, labels)
    labels.add(node.label)

    for (const [key, value] of Object.entries(data)) {
      if (key === 'id' || key === 'label' || key === 'position' || dangerousKeys.has(key)) {
        continue
      }
      ;(node as unknown as Record<string, unknown>)[key] = value
    }

    options.transformNode?.(node, fragment.kind)
    idMap.set(source.id, node.id)
    nodeIds.push(node.id)
  }

  return { idMap, nodeIds }
}

function restoreInternalEdges(
  graph: Graph,
  fragment: GraphFragment,
  idMap: Map<string, string>,
  nodeIds: readonly string[],
): { entryIds: string[]; exitIds: string[]; skippedEdges: number } {
  const addedInternalEdges: Array<{ sourceId: string; targetId: string }> = []
  let skippedEdges = 0

  for (const fragmentEdge of fragment.edges) {
    const sourceId = idMap.get(fragmentEdge.sourceNodeId)
    const targetId = idMap.get(fragmentEdge.targetNodeId)
    if (!sourceId || !targetId) {
      continue
    }

    try {
      graph.addEdge(sourceId, targetId)
      addedInternalEdges.push({ sourceId, targetId })
    } catch {
      skippedEdges += 1
    }
  }

  const hasIncoming = new Set(addedInternalEdges.map(({ targetId }) => targetId))
  const hasOutgoing = new Set(addedInternalEdges.map(({ sourceId }) => sourceId))
  const entryIds = nodeIds.filter((id) => !hasIncoming.has(id))
  const exitIds = nodeIds.filter((id) => !hasOutgoing.has(id))

  return { entryIds, exitIds, skippedEdges }
}

/**
 * Insert a fragment into the graph. Nodes get new IDs and copied labels are
 * de-duplicated. Edges are restored only when both endpoints exist and the
 * graph rules accept them.
 */
export function pasteFragment(
  graph: Graph,
  fragment: GraphFragment,
  options: PasteOptions = {},
): PasteResult {
  const { idMap, nodeIds } = addFragmentNodes(graph, fragment, true, options)

  let skippedEdges = 0
  for (const edge of fragment.edges) {
    const sourceId = idMap.get(edge.sourceNodeId) ?? edge.sourceNodeId
    const targetId = idMap.get(edge.targetNodeId) ?? edge.targetNodeId
    if (!graph.getNode(sourceId) || !graph.getNode(targetId)) {
      skippedEdges += 1
      continue
    }

    try {
      graph.addEdge(sourceId, targetId)
    } catch {
      skippedEdges += 1
    }
  }

  if (fragment.kind === 'cut' && fragment.bridgeEdges && fragment.bridgeEdges.length > 0) {
    const redundantIds = graph.findRedundantEdgeIds()
    for (const bridgeEdge of fragment.bridgeEdges) {
      const existing = graph.edges.find((edge) =>
        edge.sourceNodeId === bridgeEdge.sourceNodeId
        && edge.targetNodeId === bridgeEdge.targetNodeId)
      if (existing && redundantIds.has(existing.id)) {
        graph.removeEdge(existing.id)
      }
    }
  }

  return { nodeIds, skippedEdges }
}

/**
 * Insert a fragment onto an existing edge, splicing its entry/exit nodes
 * between the edge's source and target nodes. External edges from a cut
 * fragment are ignored because the pasted nodes are explicitly wired onto
 * `edgeId`.
 */
export function pasteFragmentOnEdge(
  graph: Graph,
  fragment: GraphFragment,
  edgeId: string,
  options: PasteOptions = {},
): PasteResult {
  const edge = graph.edges.find((candidate) => candidate.id === edgeId)
  if (!edge || fragment.nodes.length === 0) {
    return { nodeIds: [], skippedEdges: 0 }
  }

  const { idMap, nodeIds } = addFragmentNodes(graph, fragment, false, {
    transformNode: options.transformNode,
  })
  const { entryIds, exitIds, skippedEdges } = restoreInternalEdges(graph, fragment, idMap, nodeIds)

  graph.removeEdge(edge.id)
  for (const entryId of entryIds) {
    graph.addEdge(edge.sourceNodeId, entryId)
  }
  for (const exitId of exitIds) {
    graph.addEdge(exitId, edge.targetNodeId)
  }

  return { nodeIds, skippedEdges }
}

/**
 * Insert a fragment downstream of an existing node, connecting `parentNodeId`
 * to each entry node of the pasted fragment.
 */
export function pasteFragmentAfterNode(
  graph: Graph,
  fragment: GraphFragment,
  parentNodeId: string,
  options: PasteOptions = {},
): PasteResult {
  if (!graph.getNode(parentNodeId) || fragment.nodes.length === 0) {
    return { nodeIds: [], skippedEdges: 0 }
  }

  const { idMap, nodeIds } = addFragmentNodes(graph, fragment, false, {
    transformNode: options.transformNode,
  })
  const { entryIds, skippedEdges } = restoreInternalEdges(graph, fragment, idMap, nodeIds)

  for (const entryId of entryIds) {
    graph.addEdge(parentNodeId, entryId)
  }

  return { nodeIds, skippedEdges }
}

/**
 * In-memory clipboard with best-effort system clipboard mirroring.
 *
 * Same-tab paste always uses the in-memory fragment, so it does not depend on
 * clipboard permissions. The system clipboard carries a versioned envelope
 * for cross-tab paste on desktop.
 */
export class GraphClipboard {
  private fragment?: GraphFragment
  private lastWrittenText?: string
  private lastWrittenAt?: number
  private consumedCutText?: string
  private pasteCount = 0
  private systemSyncState: 'synced' | 'pending' | 'failed' = 'synced'
  private writeGeneration = 0
  private readonly listeners = new Set<() => void>()

  constructor(private readonly writeText: ClipboardWriter = defaultWriteText) {}

  get hasContent(): boolean {
    return this.fragment !== undefined
  }

  get kind(): ClipboardFragmentKind | undefined {
    return this.fragment?.kind
  }

  get summary(): ClipboardSummary | undefined {
    if (!this.fragment || this.fragment.nodes.length === 0) {
      return undefined
    }
    return {
      count: this.fragment.nodes.length,
      firstLabel: this.fragment.nodes[0].label,
      kind: this.fragment.kind,
    }
  }

  nextPasteOffsetStep(): number {
    this.pasteCount += 1
    return this.pasteCount
  }

  set(fragment: GraphFragment): void {
    this.pasteCount = 0
    this.fragment = clone(fragment)
    this.emit()
  }

  write(fragment: GraphFragment): void {
    this.consumedCutText = undefined
    this.set(fragment)
    this.mirrorToSystemClipboard(fragment)
  }

  read(): GraphFragment | undefined {
    return this.fragment ? clone(this.fragment) : undefined
  }

  /**
   * Downgrade a cut fragment after its first paste so subsequent pastes act as
   * copies instead of re-wiring incident edges or re-importing the stale cut.
   */
  consumeCut(): void {
    if (this.fragment?.kind !== 'cut') {
      return
    }
    this.consumedCutText = this.lastWrittenText
    const nodeIds = new Set(this.fragment.nodes.map(({ id }) => id))
    const downgraded: GraphFragment = {
      version: clipboardVersion,
      kind: 'copy',
      nodes: clone(this.fragment.nodes),
      edges: this.fragment.edges
        .filter((edge) => nodeIds.has(edge.sourceNodeId) && nodeIds.has(edge.targetNodeId))
        .map(({ sourceNodeId, targetNodeId }) => ({ sourceNodeId, targetNodeId })),
    }
    this.set(downgraded)
    this.mirrorToSystemClipboard(downgraded)
  }

  /** Import a system-clipboard payload. Returns false for unrelated text, a consumed cut, or a stale OS payload. */
  importText(text: string): boolean {
    if (text === this.consumedCutText) {
      return false
    }
    const parsed = parseClipboardEnvelope(text)
    if (!parsed) {
      return false
    }
    if (this.fragment && text === this.lastWrittenText) {
      return true
    }
    if (this.fragment) {
      if (parsed.writtenAt !== undefined && this.lastWrittenAt !== undefined && parsed.writtenAt < this.lastWrittenAt) {
        return false
      }
      if (
        this.systemSyncState === 'failed'
        && (parsed.writtenAt === undefined || this.lastWrittenAt === undefined || parsed.writtenAt <= this.lastWrittenAt)
      ) {
        return false
      }
    }
    this.consumedCutText = undefined
    this.lastWrittenText = text
    this.lastWrittenAt = parsed.writtenAt
    this.systemSyncState = 'synced'
    this.pasteCount = 0
    this.fragment = parsed.fragment
    this.emit()
    return true
  }

  clear(): void {
    const hadContent = this.fragment !== undefined
    this.fragment = undefined
    this.lastWrittenText = undefined
    this.lastWrittenAt = undefined
    this.consumedCutText = undefined
    this.pasteCount = 0
    this.systemSyncState = 'synced'
    if (hadContent) {
      this.emit()
    }
  }

  /** Notify when clipboard availability or fragment kind changes. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private mirrorToSystemClipboard(fragment: GraphFragment): void {
    const writtenAt = Date.now()
    const text = serializeFragment(fragment, writtenAt)
    this.lastWrittenText = text
    this.lastWrittenAt = writtenAt
    this.systemSyncState = 'pending'
    const generation = ++this.writeGeneration
    void Promise.resolve(this.writeText(text))
      .then((ok) => {
        if (this.writeGeneration === generation) {
          this.systemSyncState = ok === false ? 'failed' : 'synced'
        }
      })
      .catch(() => {
        if (this.writeGeneration === generation) {
          this.systemSyncState = 'failed'
        }
      })
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener()
    }
  }
}
