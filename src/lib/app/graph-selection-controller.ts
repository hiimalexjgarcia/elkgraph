import type { Graph, GraphNode, GraphPosition } from '../graph/graph'
import {
  findFreeFragmentPosition,
  graphNodeHeight,
  graphNodeWidth,
  nodePositionFromCenter,
} from '../graph/node-geometry'
import type { GraphCanvas } from './graph-canvas'
import { connectNodes } from './graph-connection-controller'
import {
  createFragment,
  pasteFragment,
  pasteFragmentAfterNode,
  pasteFragmentOnEdge,
  type ClipboardFragmentKind,
  type GraphClipboard,
  type GraphFragment,
  type PasteOptions,
} from './graph-clipboard'
import { isInteractivePath } from './graph-dom'
import type { GraphHistory } from './graph-history'

export type GraphSelection =
  | { type: 'node'; ids: string[] }
  | { type: 'edge'; id: string }

export interface GraphSelectionButtons {
  connect: HTMLButtonElement
  edit: HTMLButtonElement
  delete: HTMLButtonElement
  insert: HTMLButtonElement
}

export interface GraphSelectionControllerOptions {
  container: HTMLDivElement
  graph: Graph
  canvas: GraphCanvas
  buttons: GraphSelectionButtons
  history: GraphHistory
  clipboard: GraphClipboard
  itemLabel?: string
  itemsLabel?: string
  transformPastedNode?: (node: GraphNode, kind: ClipboardFragmentKind) => void
  onSelectionChange?: (selection: GraphSelection | undefined) => void
  onSelectionStatus?: (message: string) => void
  onStatus?: (message: string, options?: { transient?: boolean }) => void
}

interface PasteTargetOptions {
  edgeId?: string
  afterNodeId?: string
  position?: GraphPosition
  offsetStep?: number
}

export class GraphSelectionController {
  private selection?: GraphSelection
  private connectMode = false
  private connectSourceId?: string
  private readonly container: HTMLDivElement
  private readonly graph: Graph
  private readonly canvas: GraphCanvas
  private readonly buttons: GraphSelectionButtons
  private readonly history: GraphHistory
  private readonly clipboard: GraphClipboard
  private readonly itemLabel: string
  private readonly itemsLabel: string
  private readonly transformPastedNode?: (node: GraphNode, kind: ClipboardFragmentKind) => void
  private readonly onSelectionChange: (selection: GraphSelection | undefined) => void
  private readonly onSelectionStatus: (message: string) => void
  private readonly onStatus: (message: string, options?: { transient?: boolean }) => void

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

  private get itemLabelCapitalized(): string {
    return this.itemLabel.length === 0
      ? 'Node'
      : `${this.itemLabel[0].toUpperCase()}${this.itemLabel.slice(1)}`
  }

  constructor(options: GraphSelectionControllerOptions) {
    this.container = options.container
    this.graph = options.graph
    this.canvas = options.canvas
    this.buttons = options.buttons
    this.history = options.history
    this.clipboard = options.clipboard
    this.itemLabel = options.itemLabel?.trim() || 'node'
    this.itemsLabel = options.itemsLabel?.trim() || `${this.itemLabel}s`
    this.transformPastedNode = options.transformPastedNode
    this.onSelectionChange = options.onSelectionChange ?? (() => {})
    this.onSelectionStatus = options.onSelectionStatus ?? (() => {})
    this.onStatus = options.onStatus ?? (() => {})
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

  clear(): void {
    if (this.connectMode) {
      this.exitConnectMode()
    }
    this.setSelection(undefined)
    this.onStatus('')
  }

  selectEdge(edgeId: string): void {
    this.setSelection({ type: 'edge', id: edgeId })
  }

  toggleConnectMode(): void {
    if (this.connectMode) {
      this.exitConnectMode()
      this.onStatus('Connect mode canceled.')
      return
    }
    if (this.selection?.type !== 'node') {
      this.onStatus(`Select a ${this.itemLabel} first to start connecting.`)
      return
    }
    const sourceId = this.selectedNodeId
    if (!sourceId) {
      this.onStatus(`Select a single ${this.itemLabel} to connect.`)
      return
    }
    this.connectMode = true
    this.connectSourceId = sourceId
    this.updateConnectModeStatus()
  }

  startConnectMode(sourceId: string): void {
    this.connectMode = true
    this.connectSourceId = sourceId
    this.updateConnectModeStatus()
  }

  editSelection(): void {
    if (this.selectedNodeId) {
      this.canvas.getNodeElement(this.selectedNodeId)?.editLabel()
    } else if (this.selection?.type === 'node') {
      this.onStatus(`Select a single ${this.itemLabel} to edit its label.`)
    } else {
      this.onStatus(`Select a ${this.itemLabel} to edit its label.`)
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

  /** Copy the selected node(s) and internal edges between them. */
  copySelection(): void {
    const nodes = this.selectedNodes()
    if (nodes.length === 0) {
      this.onStatus(`Select a ${this.itemLabel} to copy.`)
      return
    }

    const fragment = createFragment(this.graph, nodes.map((node) => node.id), 'copy')
    if (!fragment) {
      this.onStatus('Nothing to copy.')
      return
    }

    this.clipboard.write(fragment)
    this.onStatus(nodes.length === 1
      ? `Copied "${nodes[0].label}".`
      : `Copied ${nodes.length} ${this.itemsLabel}.`, { transient: true })
  }

  /** Cut the selected node(s) and their incident edges so paste can restore them. */
  cutSelection(): boolean {
    const nodes = this.selectedNodes()
    if (nodes.length === 0) {
      this.onStatus(`Select a ${this.itemLabel} to cut.`)
      return false
    }

    const ids = nodes.map((node) => node.id)
    const fragment = createFragment(this.graph, ids, 'cut')
    if (!fragment) {
      this.onStatus('Nothing to cut.')
      return false
    }

    const existingEdgeKeys = new Set(
      this.graph.edges.map((edge) => `${edge.sourceNodeId}->${edge.targetNodeId}`),
    )
    const label = nodes.length === 1 ? `Cut ${this.itemLabel}` : `Cut ${nodes.length} ${this.itemsLabel}`
    const message = nodes.length === 1
      ? `${this.itemLabelCapitalized} "${nodes[0].label}" restored.`
      : `${nodes.length} ${this.itemsLabel} restored.`
    this.history.record(label, message, () => {
      for (const id of ids) {
        if (this.graph.getNode(id)) {
          this.graph.removeNode(id)
        }
      }
    }, { cut: true })

    const bridgeEdges = this.graph.edges
      .filter((edge) => !existingEdgeKeys.has(`${edge.sourceNodeId}->${edge.targetNodeId}`))
      .map(({ sourceNodeId, targetNodeId }) => ({ sourceNodeId, targetNodeId }))
    if (bridgeEdges.length > 0) {
      fragment.bridgeEdges = bridgeEdges
    }
    this.clipboard.write(fragment)

    for (const id of ids) {
      this.clearConnectSource(id)
    }
    this.setSelection(undefined)
    this.onStatus(nodes.length === 1
      ? `Cut "${nodes[0].label}".`
      : `Cut ${nodes.length} ${this.itemsLabel}.`, { transient: true })
    this.render()
    return true
  }

  duplicateSelection(): void {
    const nodes = this.selectedNodes()
    if (nodes.length === 0) {
      this.onStatus(`Select a ${this.itemLabel} to duplicate.`)
      return
    }

    const fragment = createFragment(this.graph, nodes.map((node) => node.id), 'copy')
    if (!fragment) {
      this.onStatus('Nothing to duplicate.')
      return
    }

    const label = nodes.length === 1 ? `Duplicate ${this.itemLabel}` : `Duplicate ${nodes.length} ${this.itemsLabel}`
    const message = nodes.length === 1 ? `Duplicated ${this.itemLabel} removed.` : `Duplicated ${this.itemsLabel} removed.`
    void this.insertFragment(fragment, label, message)
  }

  /**
   * Paste the in-memory clipboard. When an edge is selected (unless `standalone`
   * is true), the fragment is spliced between the edge's endpoints.
   */
  async paste(options: { standalone?: boolean; position?: GraphPosition } = {}): Promise<void> {
    if (!options.standalone && this.selection?.type === 'edge') {
      await this.pasteOnEdge(this.selection.id)
      return
    }

    await this.pasteFromClipboard({ position: options.position })
  }

  /** Paste the in-memory clipboard onto a specific edge, splitting it. */
  async pasteOnEdge(edgeId: string): Promise<void> {
    if (!this.graph.edges.some((edge) => edge.id === edgeId)) {
      return
    }

    await this.pasteFromClipboard({ edgeId })
  }

  /** Paste the in-memory clipboard downstream of a specific node. */
  async pasteAfterNode(nodeId: string): Promise<void> {
    if (!this.graph.getNode(nodeId)) {
      return
    }

    await this.pasteFromClipboard({ afterNodeId: nodeId })
  }

  private async pasteFromClipboard(target: PasteTargetOptions = {}): Promise<void> {
    const fragment = this.clipboard.read()
    if (!fragment) {
      this.onStatus('Nothing to paste.')
      return
    }

    const noun = fragment.nodes.length === 1 ? this.itemLabel : this.itemsLabel
    const cutPrefix = fragment.kind === 'cut' ? 'cut ' : ''
    const label = target.edgeId
      ? `Paste ${cutPrefix}${noun} on edge`
      : target.afterNodeId
        ? `Paste ${cutPrefix}connected ${noun}`
        : `Paste ${cutPrefix}${noun}`
    const message = fragment.nodes.length === 1
      ? `Pasted ${this.itemLabel} removed.`
      : `Pasted ${this.itemsLabel} removed.`
    let offsetStep: number | undefined
    let position = target.position
    if (!target.edgeId && !target.afterNodeId && !target.position && fragment.kind === 'copy') {
      offsetStep = this.clipboard.nextPasteOffsetStep()
      position = this.resolveCollisionFreeCopyPosition(fragment, offsetStep)
    }

    const inserted = await this.insertFragment(fragment, label, message, {
      ...target,
      position,
      offsetStep,
    })
    if (inserted && fragment.kind === 'cut') {
      this.clipboard.consumeCut()
    }
  }

  private resolveCollisionFreeCopyPosition(
    fragment: GraphFragment,
    offsetStep: number,
  ): GraphPosition | undefined {
    const connectedIds = this.graph.getConnectedNodeIds()
    if (connectedIds.size === 0) {
      return undefined
    }

    const connectedPositions = this.graph.nodes
      .filter((node) => connectedIds.has(node.id) && node.position !== undefined)
      .map((node) => node.position!)
    if (connectedPositions.length === 0) {
      return undefined
    }

    const stepX = graphNodeWidth + 20
    const stepY = graphNodeHeight + 20
    const defaultOffset = 40 * offsetStep
    const overlapsConnected = fragment.nodes.some((source) => {
      if (!source.position) {
        return false
      }
      const px = source.position.x + defaultOffset
      const py = source.position.y + defaultOffset
      return connectedPositions.some((conn) =>
        px < conn.x + stepX
        && px + stepX > conn.x
        && py < conn.y + stepY
        && py + stepY > conn.y,
      )
    })
    if (!overlapsConnected) {
      return undefined
    }

    const positionedSources = fragment.nodes
      .map((node) => node.position)
      .filter((pos): pos is GraphPosition => pos !== undefined)
    const minSourceX = positionedSources.length > 0 ? Math.min(...positionedSources.map((p) => p.x)) : 0
    const minSourceY = positionedSources.length > 0 ? Math.min(...positionedSources.map((p) => p.y)) : 0
    const fragmentOffsets = fragment.nodes.map((node) =>
      node.position
        ? { x: node.position.x - minSourceX, y: node.position.y - minSourceY }
        : { x: 0, y: 0 },
    )
    const occupied = this.graph.nodes
      .map((node) => node.position)
      .filter((pos): pos is GraphPosition => pos !== undefined)
    const maxConnectedX = Math.max(...connectedPositions.map((p) => p.x))
    return findFreeFragmentPosition(occupied, fragmentOffsets, {
      x: maxConnectedX + graphNodeWidth + 32,
      y: minSourceY,
    })
  }

  deleteNodes(nodeIds: readonly string[]): void {
    const nodes = Array.from(new Set(nodeIds))
      .map((id) => this.graph.getNode(id))
      .filter((node): node is GraphNode => node !== undefined)
    if (nodes.length === 0) {
      return
    }

    const label = nodes.length === 1 ? `Delete ${this.itemLabel}` : `Delete ${nodes.length} ${this.itemsLabel}`
    const message = nodes.length === 1
      ? `${this.itemLabelCapitalized} "${nodes[0].label}" restored.`
      : `${nodes.length} ${this.itemsLabel} restored.`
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
    this.setSelection(undefined)
    this.onStatus(nodes.length === 1
      ? `${this.itemLabelCapitalized} "${nodes[0].label}" deleted.`
      : `${nodes.length} ${this.itemsLabel} deleted.`)
    this.render()
  }

  deleteNode(nodeId: string): void {
    this.deleteNodes([nodeId])
  }

  deleteEdge(edgeId: string): void {
    const edge = this.graph.edges.find((e) => e.id === edgeId)
    if (!edge) return
    this.history.record('Delete edge', 'Edge restored.', () => {
      this.graph.removeEdge(edgeId)
    })
    this.setSelection(undefined)
    this.onStatus('Edge deleted.')
    this.render()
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
      this.onStatus(`Tap a ${this.itemLabel} or an empty area to connect.`)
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
    this.onStatus(`Creating connected ${this.itemLabel}...`)
    // GraphCanvas records this as a single history entry (node + edge).
    this.canvas.addConnectedNode(sourceId, nodePositionFromCenter(point)).then((node) => {
      this.exitConnectMode()
      this.selectNode(node.id)
      this.onStatus('Connected.')
    }).catch((error: unknown) => {
      console.error(error)
      this.onStatus(`Could not create the connected ${this.itemLabel}.`)
    })
  }

  private handleConnectNode(node: HTMLElementTagNameMap['graph-node']): void {
    if (!this.connectSourceId) {
      this.connectSourceId = node.id
      this.selectNode(node.id)
      this.onStatus(`Source selected. Tap a target ${this.itemLabel} or empty area.`)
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

  private exitConnectMode(): void {
    this.connectMode = false
    this.connectSourceId = undefined
    this.updateConnectModeStatus()
  }

  private selectedNodes(): GraphNode[] {
    return this.selectedNodeIds
      .map((id) => this.graph.getNode(id))
      .filter((node): node is GraphNode => node !== undefined)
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
    this.buttons.connect.disabled = false
    this.buttons.connect.title = singleNodeId ? 'Connect (C)' : `Select a ${this.itemLabel}, then connect (C)`
    this.buttons.edit.disabled = selectedIds.size !== 1
    this.buttons.delete.disabled = selectedIds.size === 0 && selection?.type !== 'edge'
    const deleteLabel = selection?.type === 'edge'
      ? 'Delete edge'
      : selectedIds.size > 1
        ? `Delete ${selectedIds.size} ${this.itemsLabel}`
        : `Delete selected ${this.itemLabel} (Delete)`
    this.buttons.delete.title = deleteLabel
    this.buttons.delete.setAttribute('aria-label', deleteLabel)
    this.buttons.insert.disabled = selection?.type !== 'edge'
    if (selection?.type === 'node') {
      if (selection.ids.length === 1) {
        const node = this.graph.nodes.find((n) => n.id === selection.ids[0])
        this.onSelectionStatus(node ? `Selected: ${node.label}` : `${this.itemLabelCapitalized} selected`)
      } else {
        this.onSelectionStatus(`Selected: ${selection.ids.length} ${this.itemsLabel}`)
      }
    } else if (selection?.type === 'edge') {
      this.onSelectionStatus('Edge selected')
    } else {
      this.onSelectionStatus('')
    }
    this.onSelectionChange(selection)
  }

  insertSelectedEdge(): void {
    if (this.selection?.type !== 'edge') {
      this.onStatus(`Select an edge to insert a ${this.itemLabel}.`)
      return
    }
    this.insertEdgeById(this.selection.id)
  }

  insertEdgeById(edgeId: string): void {
    const edge = this.graph.edges.find((e) => e.id === edgeId)
    if (!edge) {
      return
    }

    const before = this.history.capture()
    const node = this.graph.addNode()
    this.graph.removeEdge(edgeId)
    this.graph.addEdge(edge.sourceNodeId, node.id)
    this.graph.addEdge(node.id, edge.targetNodeId)
    this.history.commit(`Insert ${this.itemLabel} on edge`, `Inserted ${this.itemLabel} removed.`, before)

    this.setSelection(undefined)
    this.onStatus(`${this.itemLabelCapitalized} inserted on edge.`, { transient: true })
    this.canvas.render().then(() => {
      if (!this.graph.getNode(node.id)) {
        return
      }
      this.selectNode(node.id)
      this.canvas.getNodeElement(node.id)?.editLabel()
    }).catch(console.error)
  }

  private async insertFragment(
    fragment: GraphFragment,
    label: string,
    message: string,
    target: PasteTargetOptions = {},
  ): Promise<boolean> {
    if (target.edgeId && !this.graph.edges.some((edge) => edge.id === target.edgeId)) {
      return false
    }
    if (target.afterNodeId && !this.graph.getNode(target.afterNodeId)) {
      return false
    }

    const pasteOptions: PasteOptions = {
      position: target.position,
      offsetStep: target.offsetStep,
      transformNode: this.transformPastedNode,
    }
    const before = this.history.capture()
    const result = target.edgeId
      ? pasteFragmentOnEdge(this.graph, fragment, target.edgeId, pasteOptions)
      : target.afterNodeId
        ? pasteFragmentAfterNode(this.graph, fragment, target.afterNodeId, pasteOptions)
        : pasteFragment(this.graph, fragment, pasteOptions)
    if (result.nodeIds.length === 0) {
      this.onStatus('Nothing to paste.')
      return false
    }

    this.history.commit(label, message, before)
    if (target.edgeId) {
      this.setSelection(undefined)
    }
    const count = result.nodeIds.length
    const nodeWord = count === 1 ? this.itemLabel : this.itemsLabel
    const edgeWord = result.skippedEdges === 1 ? 'edge' : 'edges'
    const targetSuffix = target.edgeId ? ' on edge' : target.afterNodeId ? ' connected' : ''
    this.onStatus(result.skippedEdges > 0
      ? `Pasted ${count} ${nodeWord}${targetSuffix}; skipped ${result.skippedEdges} ${edgeWord}.`
      : `Pasted ${count} ${nodeWord}${targetSuffix}.`)

    try {
      await this.canvas.render()
    } catch (error) {
      console.error(error)
      this.onStatus(`Pasted the ${this.itemLabel}, but the canvas could not be rendered.`)
      return true
    }

    const pastedNodeIds = result.nodeIds.filter((id) => this.graph.getNode(id) !== undefined)
    if (pastedNodeIds.length === 0) {
      return true
    }
    this.canvas.highlightNodes?.(pastedNodeIds)
    this.selectNodes(pastedNodeIds)
    requestAnimationFrame(() => {
      if (this.canvas.revealNodes) {
        this.canvas.revealNodes(pastedNodeIds)
      } else {
        this.canvas.revealNode(pastedNodeIds[0])
      }
    })
    return true
  }

  private updateConnectModeStatus(): void {
    this.buttons.connect.setAttribute('aria-pressed', String(this.connectMode))
    this.buttons.connect.classList.toggle('btn-primary', this.connectMode)
    this.buttons.connect.classList.toggle('btn-outline-primary', !this.connectMode)
    // Expose connect mode on the container so touch layouts can reveal the
    // (otherwise non-interactive) endpoints only while connecting.
    this.container.classList.toggle('graph-connect-mode', this.connectMode)
    this.onStatus(this.connectMode
      ? this.connectSourceId
        ? `Tap a target ${this.itemLabel} or empty area.`
        : `Tap a source ${this.itemLabel} to begin connecting.`
      : '')
  }

  private clearConnectSource(nodeId: string): void {
    if (this.connectSourceId === nodeId) {
      this.connectSourceId = undefined
    }
  }

  private render(): void {
    this.canvas.render().catch(console.error)
  }
}
