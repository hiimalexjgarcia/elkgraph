import type { Graph, GraphNode, GraphPosition } from '../graph/graph'
import type { GraphHistory } from '../graph/graph-history'
import { layoutGraph } from '../layout/elk-layout'
import type { LayoutDirection, LayoutAlgorithm } from '../layout/elk-layout'
import {
  GraphNodeDetailsPopover,
  type NodeDetailsContent,
} from './node-details-popover'
import type { GraphNodeElement } from './node-element'
import { GraphConnectionController } from './connection-controller'
import { GraphInteractionController } from './interaction-controller'
import { GraphNodeDragController } from './node-drag-controller'
import { LayoutTransition } from './layout-transition'
import { GraphViewportController } from './viewport-controller'
import { createEdgeLabelGetter, defaultNodeAriaLabel, GraphSceneRenderer } from './scene-renderer'

export interface NodeDecorationContext<TNode extends GraphNode = GraphNode> {
  graph: Graph<TNode>
  /** Record a custom node mutation in the shared undo history (runs directly when no history is attached). */
  recordHistory: (label: string, message: string, mutate: () => void) => void
  /** Re-run node decorators and truncation checks without re-running ELK layout. */
  refreshNodes: () => void
  /** Post a status announcement in the editor status row. */
  setStatus: (message: string, options?: { transient?: boolean }) => void
}

export type NodeDecorator<TNode extends GraphNode = GraphNode> = (
  element: GraphNodeElement,
  node: TNode,
  context: NodeDecorationContext<TNode>,
) => void

export interface GraphCanvasOptions<TNode extends GraphNode = GraphNode> {
  layoutDirection?: LayoutDirection
  layoutAlgorithm?: LayoutAlgorithm
  /** When provided, connected-node creation is recorded as one undo step. */
  history?: GraphHistory<TNode>
  /** Optional hook called on each `<graph-node>` after scene sync and label edits. */
  decorateNode?: NodeDecorator<TNode>
  /** Custom accessible label builder for `<graph-node>` elements. */
  getNodeAriaLabel?: (node: TNode, graph: Graph<TNode>) => string
  /** Custom ARIA role applied to `<graph-node>` elements (defaults to `"button"`). */
  nodeRole?: string
  /** Singular item noun used for inline-editing accessible labels (defaults to `"node"`). */
  itemLabel?: string
  /** Optional provider for details popover metadata and extra controls. */
  getNodeDetails?: (node: TNode, graph: Graph<TNode>, context?: NodeDecorationContext<TNode>) => NodeDetailsContent
  /** Set to `false` to disable the built-in details popover for nodes. */
  enableNodeDetailsPopover?: boolean
  /** Reactive touch-modality predicate used for viewport fit-zoom defaults. */
  isTouchMode?: () => boolean
  /** Called whenever the viewport zoom changes (including silent initial/layout fits). */
  onZoomChange?: (zoom: number, options?: { silent?: boolean }) => void
}

/** Detail for the `graph-rendered` event dispatched on the canvas container. */
export interface GraphRenderedDetail<TNode extends GraphNode = GraphNode> {
  graph: Graph<TNode>
}

export class GraphCanvas<TNode extends GraphNode = GraphNode> {
  private readonly scene: GraphSceneRenderer<GraphNode>
  private readonly interactions: GraphInteractionController
  private readonly dragController: GraphNodeDragController
  private readonly connectionController: GraphConnectionController
  private readonly transition: LayoutTransition
  private readonly viewportController: GraphViewportController
  private readonly detailsPopover?: GraphNodeDetailsPopover<GraphNode>
  private readonly highlightTimers = new Map<string, number>()
  private renderGeneration = 0
  private pendingFitAfterRender = false
  private mounted = false
  private disposed = false
  private readonly emptyState: HTMLElement | null
  private readonly history?: GraphHistory<TNode>
  private readonly decorateNode?: NodeDecorator<GraphNode>
  private readonly getNodeAriaLabel: (node: GraphNode, graph: Graph) => string
  private readonly decorationContext: NodeDecorationContext<GraphNode>
  private layoutDirection: LayoutDirection
  private layoutAlgorithm: LayoutAlgorithm

  constructor(
    private readonly container: HTMLDivElement,
    private readonly graph: Graph<TNode>,
    private readonly viewport: HTMLDivElement,
    surface: HTMLDivElement,
    private readonly onStatus: (message: string, options?: { transient?: boolean }) => void = () => {},
    private readonly onSelectNode: (nodeId: string) => void = () => {},
    options: GraphCanvasOptions<TNode> = {},
  ) {
    this.layoutDirection = options.layoutDirection ?? 'DOWN'
    this.layoutAlgorithm = options.layoutAlgorithm ?? 'layered'
    this.container.dataset.layoutDirection = this.layoutDirection
    this.history = options.history
    this.decorateNode = options.decorateNode as NodeDecorator<GraphNode> | undefined
    this.getNodeAriaLabel = (options.getNodeAriaLabel as ((node: GraphNode, graph: Graph) => string) | undefined)
      ?? defaultNodeAriaLabel
    this.decorationContext = {
      graph: this.graph,
      recordHistory: (label, message, mutate) => {
        if (this.history) {
          this.history.record(label, message, mutate)
        } else {
          mutate()
        }
      },
      refreshNodes: () => this.refreshNodes(),
      setStatus: (message, statusOptions) => this.onStatus(message, statusOptions),
    }
    this.scene = new GraphSceneRenderer(container, {
      nodeRole: options.nodeRole,
      itemLabel: options.itemLabel,
      getNodeAriaLabel: this.getNodeAriaLabel,
    })
    this.viewportController = new GraphViewportController(
      viewport,
      surface,
      container,
      (zoom, zoomOptions) => {
        options.onZoomChange?.(zoom, zoomOptions)
        if (!zoomOptions?.silent) {
          this.onStatus(`Zoom ${Math.round(zoom * 100)}%`, { transient: true })
        }
      },
      options.isTouchMode,
    )
    this.interactions = new GraphInteractionController(container, graph, (element, id) => {
      const node = this.graph.getNode(id)
      if (node) {
        this.applyNodeDecoration(element, node)
      }
    })
    this.dragController = new GraphNodeDragController(
      container,
      graph,
      {
        getZoom: () => this.viewportController.currentZoom,
        onCommit: (id, position) => {
          const existing = this.graph.getNode(id)
          if (this.history && (existing?.position?.x !== position.x || existing?.position?.y !== position.y)) {
            this.history.record('Move node', 'Node position restored.', () => {
              this.graph.updateNodePosition(id, position)
            })
          } else {
            this.graph.updateNodePosition(id, position)
          }
        },
        suppressClick: () => this.viewportController.suppressClickOnce(),
      },
    )
    this.connectionController = new GraphConnectionController({
      graph,
      container,
      canvasPointFromClient: (x, y) => this.viewportController.canvasPointFromClient(x, y),
      addConnectedNode: (sourceId, position) => this.addConnectedNode(sourceId, position),
      render: () => {
        this.render().catch(console.error)
      },
      onStatus: (message) => this.onStatus(message),
      onSelectNode: (nodeId) => this.onSelectNode(nodeId),
      suppressClick: () => this.viewportController.suppressClickOnce(),
      history: this.history,
    })
    if (options.enableNodeDetailsPopover !== false) {
      const getNodeDetails = options.getNodeDetails
      this.detailsPopover = new GraphNodeDetailsPopover<GraphNode>({
        graph,
        container,
        host: viewport,
        getDetails: getNodeDetails
          ? (node, currentGraph) => getNodeDetails(
            node as TNode,
            currentGraph as Graph<TNode>,
            this.decorationContext as NodeDecorationContext<TNode>,
          )
          : undefined,
      })
    }
    this.transition = new LayoutTransition()
    this.emptyState = viewport.querySelector('[data-graph-role="empty-state"], #graph-empty-state')
  }

  mount(): void {
    if (this.disposed) {
      throw new Error('Cannot mount a disposed graph canvas')
    }
    if (this.mounted) {
      return
    }
    this.mounted = true
    this.viewportController.mount()
    this.interactions.mount()
    this.dragController.mount()
    this.connectionController.mount()
    this.detailsPopover?.mount()
    this.render().catch(console.error)
  }

  dispose(): void {
    if (this.disposed) {
      return
    }
    this.disposed = true
    this.renderGeneration += 1
    this.highlightTimers.forEach((timer) => window.clearTimeout(timer))
    this.highlightTimers.clear()
    this.transition.cancel()
    this.detailsPopover?.dispose()
    this.viewportController.dispose()
    this.interactions.dispose()
    this.dragController.dispose()
    this.connectionController.dispose()
    this.scene.dispose()
  }

  getNodeElement(id: string): HTMLElementTagNameMap['graph-node'] | undefined {
    return this.scene.getNodeElement(id)
  }

  canvasPointFromClient(clientX: number, clientY: number): GraphPosition | undefined {
    return this.viewportController.canvasPointFromClient(clientX, clientY)
  }

  zoomIn(): void {
    this.viewportController.zoomIn()
  }

  zoomOut(): void {
    this.viewportController.zoomOut()
  }

  fitToScreen(options: { silent?: boolean } = {}): void {
    this.viewportController.fitToScreen(options)
  }

  suppressClickOnce(): void {
    this.viewportController.suppressClickOnce()
  }

  highlightNodes(ids: readonly string[]): void {
    for (const id of ids) {
      const element = this.getNodeElement(id)
      if (!element) {
        continue
      }
      const existingTimer = this.highlightTimers.get(id)
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer)
      }
      element.classList.remove('graph-node-pasted')
      void element.offsetWidth
      element.classList.add('graph-node-pasted')
      const timer = window.setTimeout(() => {
        this.highlightTimers.delete(id)
        element.classList.remove('graph-node-pasted')
      }, 800)
      this.highlightTimers.set(id, timer)
    }
  }

  /** Fit the graph when any of the nodes are not fully inside the viewport. */
  revealNodes(ids: readonly string[]): void {
    const viewRect = this.viewport.getBoundingClientRect()
    const margin = 8
    for (const id of ids) {
      const element = this.getNodeElement(id)
      if (!element) {
        continue
      }
      const nodeRect = element.getBoundingClientRect()
      const visible = nodeRect.left >= viewRect.left + margin
        && nodeRect.right <= viewRect.right - margin
        && nodeRect.top >= viewRect.top + margin
        && nodeRect.bottom <= viewRect.bottom - margin
      if (!visible) {
        this.fitToScreen()
        return
      }
    }
  }

  /** Fit the graph when the node is not fully inside the viewport. */
  revealNode(id: string): void {
    this.revealNodes([id])
  }

  /** Open the node details popover for `nodeId` if enabled and rendered. */
  openNodeDetails(nodeId: string): boolean {
    if (!this.detailsPopover) {
      return false
    }
    const element = this.getNodeElement(nodeId)
    if (!element) {
      return false
    }
    this.detailsPopover.show(element)
    return true
  }

  /** Re-apply accessible labels, `decorateNode`, and label truncation across rendered nodes. */
  refreshNodes(): void {
    this.scene.nodeElements.forEach((element, id) => {
      const node = this.graph.getNode(id)
      if (node) {
        this.applyNodeDecoration(element, node)
      }
    })
  }

  async addConnectedNode(sourceId: string, position: GraphPosition): Promise<TNode> {
    if (!this.graph.nodes.some(({ id }) => id === sourceId)) {
      throw new Error(`Cannot create a node for source "${sourceId}"`)
    }

    const before = this.history?.capture()
    const node = this.graph.addNode(position)
    await this.render()
    this.graph.addEdge(sourceId, node.id)
    if (before) {
      this.history?.commit('Add connected node', 'Connected node removed.', before)
    }
    await this.render()
    return node
  }

  setLayoutDirection(direction: LayoutDirection): void {
    this.layoutDirection = direction
    this.container.dataset.layoutDirection = direction
    this.pendingFitAfterRender = true
    this.render().catch(console.error)
  }

  setLayoutAlgorithm(algorithm: LayoutAlgorithm): void {
    this.layoutAlgorithm = algorithm
    this.pendingFitAfterRender = true
    this.render().catch(console.error)
  }

  getLayoutAlgorithm(): LayoutAlgorithm {
    return this.layoutAlgorithm
  }

  getLayoutDirection(): LayoutDirection {
    return this.layoutDirection
  }

  private applyNodeDecoration(element: GraphNodeElement, node: TNode): void {
    const ariaLabel = this.getNodeAriaLabel(node, this.graph)
    if (element.getAttribute('aria-label') !== ariaLabel) {
      element.setAttribute('aria-label', ariaLabel)
    }
    this.decorateNode?.(element, node, this.decorationContext)
    element.syncLabelTruncation()
  }

  private updateEmptyState(): void {
    if (this.emptyState) {
      this.emptyState.hidden = this.graph.nodes.length > 0
    }
  }

  async render(): Promise<void> {
    const generation = ++this.renderGeneration
    const layout = await layoutGraph(this.graph, { direction: this.layoutDirection, algorithm: this.layoutAlgorithm })
    if (generation !== this.renderGeneration) {
      return
    }

    this.updateEmptyState()

    this.viewportController.setContentSize(layout.width, layout.height, { x: layout.minX, y: layout.minY })
    this.transition.cancel()
    const startPositions = this.scene.captureStartPositions()
    const startRoutes = this.transition.routes
    this.graph.nodes.forEach(({ id }) => {
      const position = layout.nodes.get(id)
      if (!position) {
        throw new Error(`Missing layout data for node "${id}"`)
      }
      this.graph.updateNodePosition(id, { x: position.x, y: position.y })
    })

    const initialRender = this.scene.sync(this.graph, layout, this.interactions)
    if (this.decorateNode) {
      this.scene.nodeElements.forEach((element, id) => {
        const node = this.graph.getNode(id)
        if (node) {
          this.decorateNode!(element, node, this.decorationContext)
        }
      })
    }
    // Node elements are created, removed and relabelled by the scene sync, so
    // announce the completed render for integrations that decorate nodes.
    this.container.dispatchEvent(new CustomEvent<GraphRenderedDetail<TNode>>('graph-rendered', {
      bubbles: true,
      composed: true,
      detail: { graph: this.graph },
    }))
    this.scene.nodeElements.forEach((element) => {
      element.syncLabelTruncation()
    })
    const redundantIds = this.graph.findRedundantEdgeIds()
    const edgeSvg = this.scene.edgeSvg

    if (initialRender || !edgeSvg) {
      if (initialRender) {
        this.transition.setRoutes(layout.edges)
      }
      this.scene.markRedundantEdges(redundantIds)
      this.pendingFitAfterRender = false
      this.viewportController.fitToScreen({ silent: true })
      return
    }

    this.transition.animate({
      svg: edgeSvg,
      nodeElements: this.scene.nodeElements,
      connectedNodeIds: this.graph.getConnectedNodeIds(),
      edges: this.graph.edges,
      startPositions,
      startRoutes,
      layout,
      getEdgeLabel: createEdgeLabelGetter(this.graph),
    })
    this.scene.markRedundantEdges(redundantIds)
    requestAnimationFrame(() => this.scene.markRedundantEdges(redundantIds))
    if (this.pendingFitAfterRender) {
      this.pendingFitAfterRender = false
      this.viewportController.fitToScreen({ silent: true })
    }
  }
}
