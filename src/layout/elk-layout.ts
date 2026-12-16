import type { Graph, Point } from '../graph/graph'
import { graphNodeHeight, graphNodeWidth } from '../graph/node-geometry'

type ElkLike = {
  layout(graph: Record<string, unknown>): Promise<{
    children?: Array<{ id: string; x?: number; y?: number; width?: number; height?: number }>
    edges?: Array<{ id: string; sections?: Array<{ startPoint: Point; bendPoints?: Point[]; endPoint: Point }> }>
    width?: number
    height?: number
  }>
}

let elkPromise: Promise<ElkLike> | undefined

async function getElk(): Promise<ElkLike> {
  elkPromise ??= import('elkjs/lib/elk.bundled.js').then(({ default: ELK }) => new ELK() as ElkLike)
  return elkPromise
}

export type LayoutDirection = 'DOWN' | 'RIGHT' | 'UP' | 'LEFT'
export type LayoutAlgorithm = 'layered' | 'stress' | 'force' | 'radial' | 'mrtree' | 'box'

const directionalAlgorithms = new Set<LayoutAlgorithm>(['layered', 'mrtree'])

/** True when ELK honors `elk.direction` for the given layout algorithm. */
export function algorithmSupportsDirection(algorithm: LayoutAlgorithm): boolean {
  return directionalAlgorithms.has(algorithm)
}

export interface LayoutOptions {
  direction?: LayoutDirection
  algorithm?: LayoutAlgorithm
}

export interface NodeLayout {
  x: number
  y: number
  width: number
  height: number
}

export interface EdgeRoute {
  id: string
  sections: Point[][]
}

export interface GraphLayout {
  nodes: Map<string, NodeLayout>
  edges: EdgeRoute[]
  minX: number
  minY: number
  width: number
  height: number
}

export async function layoutGraph(graph: Graph, options: LayoutOptions = {}): Promise<GraphLayout> {
  const direction = options.direction ?? 'DOWN'
  const algorithm = options.algorithm ?? 'layered'
  const connectedNodeIds = graph.getConnectedNodeIds()
  const nodesToLayout = graph.nodes.filter(
    ({ id, position }) => connectedNodeIds.has(id) || position === undefined,
  )
  const isolatedPositions: Array<[string, NodeLayout]> = []
  graph.nodes.forEach(({ id, position }) => {
    if (!connectedNodeIds.has(id) && position) {
      isolatedPositions.push([
        id,
        { x: position.x, y: position.y, width: graphNodeWidth, height: graphNodeHeight },
      ])
    }
  })

  if (nodesToLayout.length === 0) {
    const nodes = new Map(isolatedPositions)
    const values = Array.from(nodes.values())
    return {
      nodes,
      edges: [],
      minX: Math.min(0, ...values.map(({ x }) => x)),
      minY: Math.min(0, ...values.map(({ y }) => y)),
      width: Math.max(0, ...values.map(({ x, width }) => x + width)),
      height: Math.max(0, ...values.map(({ y, height }) => y + height)),
    }
  }

  const elkGraph = {
    id: 'root',
    layoutOptions: {
      'elk.algorithm': algorithm,
      'elk.direction': direction,
      'elk.edgeRouting': 'ORTHOGONAL',
      ...(algorithm === 'layered'
        ? {
            'elk.layered.spacing.baseValue': '100',
            'elk.layered.nodePlacement.bk.fixedAlignment': 'BALANCED',
          }
        : {}),
    },
    children: nodesToLayout.map(({ id }) => ({
      id,
      width: graphNodeWidth,
      height: graphNodeHeight,
    })),
    edges: graph.edges.map(({ id, sourceNodeId, targetNodeId }) => ({
      id,
      sources: [sourceNodeId],
      targets: [targetNodeId],
    })),
  }

  const elk = await getElk()
  const result = await elk.layout(elkGraph)
  const laidOutNodes = new Map<string, NodeLayout>(
    (result.children ?? []).map(({ id, x, y, width, height }) => {
      if (x === undefined || y === undefined || width === undefined || height === undefined) {
        throw new Error(`ELK did not return complete layout data for node "${id}"`)
      }
      return [id, { x, y, width, height }] as [string, NodeLayout]
    }),
  )

  if (result.width === undefined || result.height === undefined) {
    throw new Error('ELK did not return graph dimensions')
  }

  const nodes = new Map(laidOutNodes)
  isolatedPositions.forEach(([id, position]) => nodes.set(id, position))
  const values = Array.from(nodes.values())
  return {
    nodes,
    edges: (result.edges ?? []).map(({ id, sections }) => ({
      id,
      sections: (sections ?? []).map(({ startPoint, bendPoints, endPoint }) => [
        startPoint,
        ...(bendPoints ?? []),
        endPoint,
      ]),
    })),
    minX: Math.min(0, ...values.map(({ x }) => x)),
    minY: Math.min(0, ...values.map(({ y }) => y)),
    width: Math.max(result.width, ...values.map(({ x, width }) => x + width)),
    height: Math.max(result.height, ...values.map(({ y, height }) => y + height)),
  }
}
