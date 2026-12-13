import type { Graph, GraphEdge, GraphNode } from '../graph/graph'

/**
 * Node shape stored in a history snapshot. The index signature keeps extra
 * own properties (for example the demo's `completed` flag) when the graph is
 * restored.
 */
export type HistoryNode = GraphNode & Record<string, unknown>

export interface GraphSnapshot {
  nodes: HistoryNode[]
  edges: GraphEdge[]
}

export interface GraphHistoryEntry {
  /** Short action name, e.g. "Delete node". */
  label: string
  /** Status message shown after undoing the action. */
  message: string
  snapshot: GraphSnapshot
  /** True when the recorded action cut nodes onto the clipboard. */
  cut?: boolean
}

/** Number of undo steps kept in memory. */
const historyLimit = 50

function clone<T>(value: T): T {
  return structuredClone(value)
}

/**
 * Snapshot-based undo/redo for a graph.
 *
 * Every entry stores the complete graph state *before* an action. Snapshots
 * are small for interactive graphs and make actions such as `removeNode()`
 * (which rewires edges) undoable without a command-specific inverse.
 */
export class GraphHistory<TNode extends GraphNode = GraphNode> {
  private readonly undoStack: GraphHistoryEntry[] = []
  private readonly redoStack: GraphHistoryEntry[] = []
  private readonly listeners = new Set<() => void>()

  constructor(private readonly graph: Graph<TNode>) {}

  get canUndo(): boolean {
    return this.undoStack.length > 0
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0
  }

  get undoCount(): number {
    return this.undoStack.length
  }

  get redoCount(): number {
    return this.redoStack.length
  }

  /** Label of the action that `undo()` would revert. */
  get undoLabel(): string | undefined {
    return this.undoStack[this.undoStack.length - 1]?.label
  }

  /** Label of the action that `redo()` would reapply. */
  get redoLabel(): string | undefined {
    return this.redoStack[this.redoStack.length - 1]?.label
  }

  /** Clone the current graph state. */
  capture(): GraphSnapshot {
    return clone<GraphSnapshot>({
      nodes: this.graph.nodes as HistoryNode[],
      edges: this.graph.edges,
    })
  }

  /**
   * Capture the graph, run a mutation, then push one history entry. The entry
   * is not pushed when the mutation throws.
   */
  record(label: string, message: string, mutate: () => void, options?: { cut?: boolean }): void {
    const before = this.capture()
    mutate()
    this.push(label, message, before, options)
  }

  /**
   * Push a pre-captured snapshot. Use this for asynchronous actions where the
   * snapshot has to be taken before awaiting a render.
   */
  commit(label: string, message: string, before: GraphSnapshot, options?: { cut?: boolean }): void {
    this.push(label, message, before, options)
  }

  undo(): GraphHistoryEntry | undefined {
    const entry = this.undoStack.pop()
    if (!entry) {
      return undefined
    }

    this.redoStack.push({
      label: entry.label,
      message: entry.message,
      snapshot: this.capture(),
      cut: entry.cut,
    })
    this.restore(entry.snapshot)
    this.emit()
    return entry
  }

  redo(): GraphHistoryEntry | undefined {
    const entry = this.redoStack.pop()
    if (!entry) {
      return undefined
    }

    this.undoStack.push({
      label: entry.label,
      message: entry.message,
      snapshot: this.capture(),
      cut: entry.cut,
    })
    this.restore(entry.snapshot)
    this.emit()
    return entry
  }

  clear(): void {
    if (this.undoStack.length === 0 && this.redoStack.length === 0) {
      return
    }
    this.undoStack.length = 0
    this.redoStack.length = 0
    this.emit()
  }

  /** Notify when entries are pushed, undone, redone or cleared. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private push(
    label: string,
    message: string,
    before: GraphSnapshot,
    options?: { cut?: boolean },
  ): void {
    this.undoStack.push({
      label,
      message,
      snapshot: before,
      ...(options?.cut ? { cut: true } : {}),
    })
    if (this.undoStack.length > historyLimit) {
      this.undoStack.shift()
    }
    // Any new action invalidates the redo branch.
    this.redoStack.length = 0
    this.emit()
  }

  private restore(snapshot: GraphSnapshot): void {
    const nodes = clone(snapshot.nodes) as TNode[]
    const edges = clone(snapshot.edges)
    this.graph.nodes.splice(0, this.graph.nodes.length, ...nodes)
    this.graph.edges.splice(0, this.graph.edges.length, ...edges)
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener()
    }
  }
}
