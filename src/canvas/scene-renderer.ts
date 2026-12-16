import type { Graph, GraphNode } from '../graph/graph'
import type { GraphLayout, NodeLayout } from '../layout/elk-layout'
import { renderEdgeRoutes } from '../rendering/svg-edge-renderer'
import { GraphInteractionController } from './interaction-controller'

export interface GraphSceneRendererOptions<TNode extends GraphNode = GraphNode> {
  nodeRole?: string
  itemLabel?: string
  getNodeAriaLabel?: (node: TNode, graph: Graph<TNode>) => string
}

export const defaultNodeAriaLabel = (node: GraphNode): string => `Node: ${node.label}`

export function createEdgeLabelGetter(graph: Graph): (edgeId: string) => string {
  return (edgeId: string): string => {
    const edge = graph.edges.find((e) => e.id === edgeId)
    if (!edge) return `Connection ${edgeId}`
    const sourceNode = graph.nodes.find((n) => n.id === edge.sourceNodeId)
    const targetNode = graph.nodes.find((n) => n.id === edge.targetNodeId)
    const sourceLabel = sourceNode?.label || edge.sourceNodeId
    const targetLabel = targetNode?.label || edge.targetNodeId
    return `Edge from ${sourceLabel} to ${targetLabel}`
  }
}

export class GraphSceneRenderer<TNode extends GraphNode = GraphNode> {
  readonly nodeElements = new Map<string, HTMLElementTagNameMap['graph-node']>()
  private renderedEdges?: SVGSVGElement
  private readonly nodeRole: string
  private readonly itemLabel: string
  private readonly getNodeAriaLabel: (node: TNode, graph: Graph<TNode>) => string

  constructor(
    private readonly container: HTMLDivElement,
    options: GraphSceneRendererOptions<TNode> = {},
  ) {
    this.nodeRole = options.nodeRole ?? 'button'
    this.itemLabel = options.itemLabel?.trim() || 'node'
    this.getNodeAriaLabel = options.getNodeAriaLabel ?? defaultNodeAriaLabel
  }

  get edgeSvg(): SVGSVGElement | undefined {
    return this.renderedEdges
  }

  getNodeElement(id: string): HTMLElementTagNameMap['graph-node'] | undefined {
    return this.nodeElements.get(id)
  }

  markRedundantEdges(redundantIds: Set<string>): void {
    this.renderedEdges
      ?.querySelectorAll<SVGPathElement>('path.graph-edge-line[data-edge-id]')
      .forEach((path) => {
        path.classList.toggle('graph-edge-redundant', redundantIds.has(path.dataset.edgeId ?? ''))
      })
  }

  dispose(): void {
    this.nodeElements.forEach((node) => node.remove())
    this.nodeElements.clear()
    this.renderedEdges?.remove()
    this.renderedEdges = undefined
  }

  captureStartPositions(): Map<string, { x: number; y: number }> {
    return new Map(
      Array.from(this.nodeElements, ([id, node]) => [
        id,
        { x: node.offsetLeft, y: node.offsetTop },
      ]),
    )
  }

  sync(graph: Graph<TNode>, layout: GraphLayout, interactions: GraphInteractionController): boolean {
    const currentNodeIds = new Set(graph.nodes.map(({ id }) => id))
    this.nodeElements.forEach((node, id) => {
      if (!currentNodeIds.has(id)) {
        node.remove()
        this.nodeElements.delete(id)
      }
    })

    const connectedNodeIds = graph.getConnectedNodeIds()
    graph.nodes.forEach((graphNode) => {
      const { id, label } = graphNode
      const position = this.getNodeLayout(layout, id)
      let node = this.nodeElements.get(id)
      if (!node) {
        node = this.createNode(graphNode, position, interactions, graph)
        this.nodeElements.set(id, node)
      } else if (node.getLabel() !== label) {
        node.setLabel(label)
      }

      node.style.width = `${position.width}px`
      node.style.height = `${position.height}px`
      if (node.dataset.itemLabel !== this.itemLabel) {
        node.dataset.itemLabel = this.itemLabel
      }
      if (node.getAttribute('role') !== this.nodeRole) {
        node.setAttribute('role', this.nodeRole)
      }
      const ariaLabel = this.getNodeAriaLabel(graphNode, graph)
      if (node.getAttribute('aria-label') !== ariaLabel) {
        node.setAttribute('aria-label', ariaLabel)
      }
      node.classList.toggle('graph-node-draggable', !connectedNodeIds.has(id))
    })

    if (this.renderedEdges) {
      return false
    }

    this.renderedEdges = renderEdgeRoutes(layout.edges, layout.width, layout.height, createEdgeLabelGetter(graph))
    this.container.prepend(this.renderedEdges)
    return true
  }

  private createNode(
    graphNode: TNode,
    position: NodeLayout,
    interactions: GraphInteractionController,
    graph: Graph<TNode>,
  ): HTMLElementTagNameMap['graph-node'] {
    const node = document.createElement('graph-node')
    node.id = graphNode.id
    node.dataset.itemLabel = this.itemLabel
    node.setLabel(graphNode.label)
    node.style.left = `${position.x}px`
    node.style.top = `${position.y}px`
    node.style.width = `${position.width}px`
    node.style.height = `${position.height}px`
    node.tabIndex = 0
    node.setAttribute('role', this.nodeRole)
    node.setAttribute('aria-label', this.getNodeAriaLabel(graphNode, graph))
    this.container.appendChild(node)
    interactions.attachNode(node, graphNode.id)
    return node
  }

  private getNodeLayout(layout: GraphLayout, id: string): NodeLayout {
    const position = layout.nodes.get(id)
    if (!position) {
      throw new Error(`Missing layout data for node "${id}"`)
    }
    return position
  }
}
