import type { Graph, GraphNode } from '../graph/graph'
import type { GraphHistory } from '../graph/graph-history'
import { nodePositionFromCenter } from '../graph/node-geometry'
import type { GraphCanvas } from '../canvas/graph-canvas'
import { connectNodes } from '../canvas/connection-controller'
import { isInteractivePath } from '../dom/interaction'
import { resolveEditorLabels, type ResolvedEditorLabels } from './editor-labels'

export type GraphSelection =
  | { type: 'node'; ids: string[] }
  | { type: 'edge'; id: string }

export interface GraphSelectionButtons {
  connect: HTMLButtonElement
  multiSelect?: HTMLButtonElement | null
  edit?: HTMLButtonElement | null
  delete?: HTMLButtonElement | null
  insert?: HTMLButtonElement | null
}

export interface GraphSelectionControllerOptions {
  container: HTMLDivElement
  graph: Graph
  canvas: GraphCanvas
  buttons: GraphSelectionButtons
  history: GraphHistory
  labels?: ResolvedEditorLabels
  itemLabel?: string
  itemsLabel?: string
  coarsePointer?: boolean
  isTouchMode?: () => boolean
  onBeforeEnterConnectMode?: () => void
  onBeforeEnterMultiSelectMode?: () => void
  onSelectionChange?: (selection: GraphSelection | undefined) => void
  onModeChange?: () => void
  onSelectionStatus?: (message: string) => void
  onStatus?: (message: string, options?: { transient?: boolean }) => void
}

/**
 * Owns node/edge selection state, connect mode, multi-select mode, and
 * node/edge deletion or edge-insertion edits.
 */
export class GraphSelectionController {
  private selection?: GraphSelection
  private connectMode = false
  private multiSelectMode = false
  private connectSourceId?: string
  private readonly container: HTMLDivElement
  private readonly graph: Graph
  private readonly canvas: GraphCanvas
  private readonly buttons: GraphSelectionButtons
  private readonly history: GraphHistory
  private readonly labels: ResolvedEditorLabels
  private readonly isTouchMode: () => boolean
  private readonly onBeforeEnterConnectMode: () => void
  private readonly onBeforeEnterMultiSelectMode: () => void
  private readonly onSelectionChange: (selection: GraphSelection | undefined) => void
  private readonly onModeChange: () => void
  private readonly onSelectionStatus: (message: string) => void
  private readonly onStatus: (message: string, options?: { transient?: boolean }) => void

  constructor(options: GraphSelectionControllerOptions) {
    this.container = options.container
    this.graph = options.graph
    this.canvas = options.canvas
    this.buttons = options.buttons
    this.history = options.history
    this.labels = options.labels ?? resolveEditorLabels({
      item: options.itemLabel,
      items: options.itemsLabel,
    })
    this.isTouchMode = options.isTouchMode ?? (() => options.coarsePointer ?? false)
    this.onBeforeEnterConnectMode = options.onBeforeEnterConnectMode ?? (() => {})
    this.onBeforeEnterMultiSelectMode = options.onBeforeEnterMultiSelectMode ?? (() => {})
    this.onSelectionChange = options.onSelectionChange ?? (() => {})
    this.onModeChange = options.onModeChange ?? (() => {})
    this.onSelectionStatus = options.onSelectionStatus ?? (() => {})
    this.onStatus = options.onStatus ?? (() => {})
  }

  get isConnectMode(): boolean {
    return this.connectMode
  }

  get isMultiSelectMode(): boolean {
    return this.multiSelectMode
  }

  get selectionType(): GraphSelection['type'] | undefined {
    return this.selection?.type
  }

  get selectedNodeIds(): readonly string[] {
    return this.selection?.type === 'node' ? this.selection.ids : []
  }

  get selectedNodeId(): string | undefined {
    return this.selection?.type === 'node' && this.selection.ids.length === 1
      ? this.selection.ids[0]
      : undefined
  }

  get selectedEdgeId(): string | undefined {
    return this.selection?.type === 'edge' ? this.selection.id : undefined
  }

  isNodeSelected(nodeId: string): boolean {
    return this.selection?.type === 'node' && this.selection.ids.includes(nodeId)
  }

  selectNodes(nodeIds: readonly string[], options: { focus?: boolean } = {}): void {
    const uniqueIds = Array.from(new Set(nodeIds))
      .filter((id) => this.graph.getNode(id) !== undefined)
    if (uniqueIds.length === 0) {
      this.setSelection(undefined)
      return
    }
    this.setSelection({ type: 'node', ids: uniqueIds })
    // Move focus when a single node is selected so :focus and .graph-node-selected
    // share the same outline cleanly.
    if (uniqueIds.length === 1 && options.focus !== false) {
      this.canvas.getNodeElement(uniqueIds[0])?.focus()
    }
  }

  selectNode(nodeId: string): void {
    this.selectNodes([nodeId])
  }

  toggleNodeSelection(nodeId: string): void {
    if (!this.graph.getNode(nodeId)) {
      return
    }

    const current = this.selectedNodeIds
    if (current.includes(nodeId)) {
      const remaining = current.filter((id) => id !== nodeId)
      const element = this.canvas.getNodeElement(nodeId)
      if (element && typeof document !== 'undefined' && document.activeElement === element) {
        element.blur()
      }
      this.selectNodes(remaining, { focus: false })
      return
    }

    this.selectNodes([...current, nodeId], { focus: false })
    this.canvas.getNodeElement(nodeId)?.focus()
  }

  selectAllNodes(): boolean {
    const allIds = this.graph.nodes.map((node) => node.id)
    if (allIds.length === 0) {
      return false
    }
    this.selectNodes(allIds, { focus: false })
    return true
  }

  selectEdge(edgeId: string): void {
    this.setSelection({ type: 'edge', id: edgeId })
  }

  clearSelection(): void {
    this.setSelection(undefined)
  }

  clear(): void {
    if (this.connectMode) {
      this.exitConnectMode({ silent: true })
    }
    if (this.multiSelectMode) {
      this.exitMultiSelectMode({ silent: true })
    }
    this.setSelection(undefined)
    this.onStatus('')
  }

  clearConnectSource(nodeId: string): void {
    if (this.connectSourceId === nodeId) {
      this.connectSourceId = undefined
    }
  }

  toggleMultiSelectMode(): void {
    if (this.multiSelectMode) {
      this.cancelMultiSelectMode()
      return
    }
    if (this.graph.nodes.length === 0) {
      this.onStatus(`Add a ${this.labels.item} first to select.`, { transient: true })
      return
    }
    this.cancelConnectMode({ silent: true })
    this.onBeforeEnterMultiSelectMode()
    this.multiSelectMode = true
    this.updateMultiSelectModeStatus()
  }

  cancelMultiSelectMode(options: { silent?: boolean } = {}): boolean {
    if (!this.multiSelectMode) {
      return false
    }
    this.exitMultiSelectMode(options)
    if (!options.silent) {
      this.onStatus('Multi-select off.', { transient: true })
    }
    return true
  }

  toggleConnectMode(): void {
    if (this.connectMode) {
      this.cancelConnectMode()
      return
    }
    if (this.graph.nodes.length === 0) {
      this.onStatus(`Add a ${this.labels.item} first to connect.`, { transient: true })
      return
    }
    if (this.selection?.type === 'node' && this.selection.ids.length > 1) {
      this.onStatus(`Select a single ${this.labels.item} to connect.`, { transient: true })
      return
    }
    this.cancelMultiSelectMode({ silent: true })
    this.onBeforeEnterConnectMode()
    this.connectMode = true
    this.connectSourceId = this.selectedNodeId
    this.updateConnectModeStatus()
  }

  startConnectMode(sourceId: string): void {
    this.cancelMultiSelectMode({ silent: true })
    this.onBeforeEnterConnectMode()
    this.connectMode = true
    this.connectSourceId = sourceId
    this.updateConnectModeStatus()
  }

  cancelConnectMode(options: { silent?: boolean } = {}): boolean {
    if (!this.connectMode) {
      return false
    }
    this.exitConnectMode(options)
    if (!options.silent) {
      this.onStatus('Connect mode canceled.', { transient: true })
    }
    return true
  }

  editSelection(): void {
    if (this.selectedNodeId) {
      this.canvas.getNodeElement(this.selectedNodeId)?.editLabel()
    } else if (this.selection?.type === 'node') {
      this.onStatus(`Select a single ${this.labels.item} to edit its label.`)
    } else {
      this.onStatus(`Select a ${this.labels.item} to edit its label.`)
    }
  }

  deleteSelection(): void {
    if (!this.selection) {
      this.onStatus('Nothing selected to delete.')
      return
    }

    if (this.selection.type === 'node') {
      this.deleteNodes(this.selection.ids)
    } else {
      this.deleteEdge(this.selection.id)
    }
  }

  deleteNodes(nodeIds: readonly string[]): void {
    const nodes = Array.from(new Set(nodeIds))
      .map((id) => this.graph.getNode(id))
      .filter((node): node is GraphNode => node !== undefined)
    if (nodes.length === 0) {
      return
    }

    const { item, items, itemCapitalized } = this.labels
    const label = nodes.length === 1 ? `Delete ${item}` : `Delete ${nodes.length} ${items}`
    const message = nodes.length === 1
      ? `${itemCapitalized} "${nodes[0].label}" restored.`
      : `${nodes.length} ${items} restored.`
    this.history.record(label, message, () => {
      for (const node of nodes) {
        if (this.graph.getNode(node.id)) {
          this.graph.removeNode(node.id)
        }
      }
    })
    for (const node of nodes) {
      this.clearConnectSource(node.id)
    }
    if (this.graph.nodes.length === 0) {
      this.cancelMultiSelectMode({ silent: true })
    }
    this.setSelection(undefined)
    this.onStatus(nodes.length === 1
      ? `${itemCapitalized} "${nodes[0].label}" deleted.`
      : `${nodes.length} ${items} deleted.`)
    this.render()
  }

  deleteNode(nodeId: string): void {
    this.deleteNodes([nodeId])
  }

  deleteEdge(edgeId: string): void {
    const edge = this.graph.edges.find((e) => e.id === edgeId)
    if (!edge) {
      return
    }
    this.history.record('Delete edge', 'Edge restored.', () => {
      this.graph.removeEdge(edgeId)
    })
    this.setSelection(undefined)
    this.onStatus('Edge deleted.')
    this.render()
  }

  insertSelectedEdge(): void {
    if (this.selection?.type !== 'edge') {
      this.onStatus(`Select an edge to insert a ${this.labels.item}.`)
      return
    }
    this.insertEdgeById(this.selection.id)
  }

  insertEdgeById(edgeId: string): void {
    const edge = this.graph.edges.find((e) => e.id === edgeId)
    if (!edge) {
      return
    }

    const { item, itemCapitalized } = this.labels
    const before = this.history.capture()
    const node = this.graph.addNode()
    this.graph.removeEdge(edgeId)
    this.graph.addEdge(edge.sourceNodeId, node.id)
    this.graph.addEdge(node.id, edge.targetNodeId)
    this.history.commit(`Insert ${item} on edge`, `Inserted ${item} removed.`, before)

    this.setSelection(undefined)
    this.onStatus(`${itemCapitalized} inserted on edge.`, { transient: true })
    this.canvas.render().then(() => {
      if (!this.graph.getNode(node.id)) {
        return
      }
      this.selectNode(node.id)
      this.canvas.getNodeElement(node.id)?.editLabel()
    }).catch(console.error)
  }

  handleCanvasClick(
    event: MouseEvent,
    node?: HTMLElementTagNameMap['graph-node'],
    edge?: SVGPathElement,
  ): void {
    if (isInteractivePath(event.composedPath())) {
      return
    }

    if (this.connectMode) {
      this.handleConnectModeClick(event, node, edge)
      return
    }

    if (this.multiSelectMode) {
      if (node) {
        this.toggleNodeSelection(node.id)
      } else if (edge?.dataset.edgeId) {
        this.cancelMultiSelectMode({ silent: true })
        this.selectEdge(edge.dataset.edgeId)
      }
      return
    }

    if (node) {
      if (event.shiftKey) {
        this.toggleNodeSelection(node.id)
      } else {
        this.selectNode(node.id)
      }
    } else if (edge?.dataset.edgeId) {
      this.selectEdge(edge.dataset.edgeId)
    } else if (!event.shiftKey) {
      this.setSelection(undefined)
    }
  }

  private handleConnectModeClick(
    event: MouseEvent,
    node?: HTMLElementTagNameMap['graph-node'],
    edge?: SVGPathElement,
  ): void {
    if (node) {
      this.handleConnectNode(node)
      return
    }

    if (edge) {
      const verb = this.isTouchMode() ? 'Tap' : 'Click'
      this.onStatus(`${verb} a ${this.labels.item} or an empty area to connect.`)
      return
    }

    if (!this.connectSourceId) {
      return
    }

    const point = this.canvas.canvasPointFromClient(event.clientX, event.clientY)
    if (!point) {
      return
    }

    const sourceId = this.connectSourceId
    this.connectSourceId = undefined
    this.onStatus(`Creating connected ${this.labels.item}...`)
    // GraphCanvas records this as a single history entry (node + edge).
    this.canvas.addConnectedNode(sourceId, nodePositionFromCenter(point)).then((created) => {
      this.exitConnectMode()
      this.selectNode(created.id)
      this.onStatus('Connected.')
    }).catch((error: unknown) => {
      console.error(error)
      this.onStatus(`Could not create the connected ${this.labels.item}.`)
    })
  }

  private handleConnectNode(node: HTMLElementTagNameMap['graph-node']): void {
    if (!this.connectSourceId) {
      this.connectSourceId = node.id
      this.selectNode(node.id)
      const message = this.isTouchMode()
        ? `Source selected. Tap a target ${this.labels.item} or empty area.`
        : `Source selected. Click a target ${this.labels.item} or empty area. Press Esc to cancel.`
      this.onStatus(message)
      return
    }

    const before = this.history.capture()
    const result = connectNodes(this.graph, this.connectSourceId, node.id)
    if (!result.ok) {
      this.onStatus(result.message)
      return
    }

    this.history.commit('Connect nodes', 'Edge removed.', before)
    this.connectSourceId = undefined
    this.exitConnectMode()
    this.selectNode(node.id)
    this.onStatus('Connected.')
    this.render()
  }

  private exitConnectMode(options: { silent?: boolean } = {}): void {
    this.connectMode = false
    this.connectSourceId = undefined
    this.updateConnectModeStatus(options)
  }

  private exitMultiSelectMode(options: { silent?: boolean } = {}): void {
    this.multiSelectMode = false
    this.updateMultiSelectModeStatus(options)
  }

  private setSelection(selection: GraphSelection | undefined): void {
    this.selection = selection
    const selectedIds = new Set(selection?.type === 'node' ? selection.ids : [])
    this.container.querySelectorAll<HTMLElementTagNameMap['graph-node']>('graph-node')
      .forEach((node) => node.classList.toggle('graph-node-selected', selectedIds.has(node.id)))
    this.container.querySelectorAll<SVGPathElement>('.graph-edges path[data-edge-id]')
      .forEach((edge) => edge.classList.toggle(
        'graph-edge-selected',
        selection?.type === 'edge' && selection.id === edge.dataset.edgeId,
      ))
    const singleNodeId = selectedIds.size === 1 && selection?.type === 'node'
      ? selection.ids[0]
      : undefined
    const { item, items, itemCapitalized } = this.labels
    const isEmpty = this.graph.nodes.length === 0
    this.buttons.connect.disabled = isEmpty
    this.buttons.connect.title = isEmpty
      ? `Add a ${item} first to connect`
      : singleNodeId ? 'Connect (C)' : `Connect ${items} (C)`
    if (this.buttons.multiSelect) {
      this.buttons.multiSelect.disabled = isEmpty
    }
    if (this.buttons.edit) {
      this.buttons.edit.disabled = selectedIds.size !== 1
    }
    if (this.buttons.delete) {
      this.buttons.delete.disabled = selectedIds.size === 0 && selection?.type !== 'edge'
      const deleteLabel = selection?.type === 'edge'
        ? 'Delete edge'
        : selectedIds.size > 1
          ? `Delete ${selectedIds.size} ${items}`
          : `Delete selected ${item} (Delete)`
      this.buttons.delete.title = deleteLabel
      this.buttons.delete.setAttribute('aria-label', deleteLabel)
    }
    if (this.buttons.insert) {
      this.buttons.insert.disabled = selection?.type !== 'edge'
    }
    if (selection?.type === 'node') {
      if (selection.ids.length === 1) {
        const node = this.graph.nodes.find((n) => n.id === selection.ids[0])
        this.onSelectionStatus(node ? `Selected: ${node.label}` : `${itemCapitalized} selected`)
      } else {
        this.onSelectionStatus(`Selected: ${selection.ids.length} ${items}`)
      }
    } else if (selection?.type === 'edge') {
      this.onSelectionStatus('Edge selected')
    } else {
      this.onSelectionStatus('')
    }
    this.onSelectionChange(selection)
  }

  private updateConnectModeStatus(options: { silent?: boolean } = {}): void {
    this.buttons.connect.setAttribute('aria-pressed', String(this.connectMode))
    this.buttons.connect.classList.toggle('btn-primary', this.connectMode)
    this.buttons.connect.classList.toggle('btn-outline-primary', !this.connectMode)
    // Expose connect mode on the container so touch layouts can reveal the
    // (otherwise non-interactive) endpoints only while connecting.
    this.container.classList.toggle('graph-connect-mode', this.connectMode)
    if (this.connectMode) {
      const message = this.isTouchMode()
        ? this.connectSourceId
          ? `Tap a target ${this.labels.item} or empty area.`
          : `Tap a source ${this.labels.item} to begin connecting.`
        : this.connectSourceId
          ? `Click a target ${this.labels.item} or empty area. Press Esc to cancel.`
          : `Click a source ${this.labels.item} to begin connecting. Press Esc to cancel.`
      this.onStatus(message)
    } else if (!options.silent) {
      this.onStatus('')
    }
    this.onModeChange()
  }

  private updateMultiSelectModeStatus(options: { silent?: boolean } = {}): void {
    const button = this.buttons.multiSelect
    if (button) {
      button.setAttribute('aria-pressed', String(this.multiSelectMode))
      button.classList.toggle('btn-primary', this.multiSelectMode)
      button.classList.toggle('btn-outline-secondary', !this.multiSelectMode)
      button.classList.toggle('active', this.multiSelectMode)
    }
    this.container.classList.toggle('graph-multi-select-mode', this.multiSelectMode)
    if (this.multiSelectMode) {
      const message = this.isTouchMode()
        ? `Multi-select on. Tap ${this.labels.items} to toggle selection.`
        : `Multi-select on. Click ${this.labels.items} to toggle selection. Press Esc to exit.`
      this.onStatus(message)
    } else if (!options.silent) {
      this.onStatus('')
    }
    this.onModeChange()
  }

  private render(): void {
    this.canvas.render().catch(console.error)
  }
}
