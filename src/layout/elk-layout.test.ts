import { describe, expect, it } from 'vitest'
import { Graph } from '../graph/graph'
import { graphNodeHeight, graphNodeWidth } from '../graph/node-geometry'
import { algorithmSupportsDirection, layoutGraph } from './elk-layout'

describe('layoutGraph', () => {
  it('preserves positioned isolated nodes without affecting connected node layout', async () => {
    const nodes = [
      { id: 'a', label: 'A' },
      { id: 'b', label: 'B' },
    ]
    const edges = [{ id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' }]
    const connectedLayout = await layoutGraph(new Graph(nodes, edges))
    const isolatedPosition = { x: 800, y: 420 }
    const layoutWithIsolatedNode = await layoutGraph(new Graph(
      [...nodes, { id: 'free', label: 'Free', position: isolatedPosition }],
      edges,
    ))

    expect(layoutWithIsolatedNode.nodes.get('a')).toEqual(connectedLayout.nodes.get('a'))
    expect(layoutWithIsolatedNode.nodes.get('b')).toEqual(connectedLayout.nodes.get('b'))
    expect(layoutWithIsolatedNode.nodes.get('free')).toEqual({
      ...isolatedPosition,
      width: graphNodeWidth,
      height: graphNodeHeight,
    })
  })

  it('returns saved positions when every node is isolated', async () => {
    const position = { x: 180, y: 240 }
    const layout = await layoutGraph(new Graph(
      [{ id: 'free', label: 'Free', position }],
      [],
    ))

    expect(layout.nodes.get('free')).toEqual({
      ...position,
      width: graphNodeWidth,
      height: graphNodeHeight,
    })
    expect(layout.edges).toEqual([])
  })

  it('honors layout direction', async () => {
    const graph = new Graph(
      [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
      ],
      [{ id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' }],
    )

    const down = await layoutGraph(graph, { direction: 'DOWN' })
    const right = await layoutGraph(graph, { direction: 'RIGHT' })

    const aDown = down.nodes.get('a')!
    const bDown = down.nodes.get('b')!
    const aRight = right.nodes.get('a')!
    const bRight = right.nodes.get('b')!

    expect(bDown.y).toBeGreaterThan(aDown.y)
    expect(bRight.x).toBeGreaterThan(aRight.x)
  })

  it('tracks negative minX/minY bounds when isolated nodes sit left or above origin', async () => {
    const layout = await layoutGraph(new Graph(
      [
        { id: 'a', label: 'A', position: { x: -120, y: -40 } },
        { id: 'b', label: 'B', position: { x: 80, y: 60 } },
      ],
      [],
    ))

    expect(layout.minX).toBe(-120)
    expect(layout.minY).toBe(-40)
    expect(layout.width).toBe(80 + graphNodeWidth)
    expect(layout.height).toBe(60 + graphNodeHeight)
  })
})

describe('algorithmSupportsDirection', () => {
  it('returns true only for directional algorithms', () => {
    expect(algorithmSupportsDirection('layered')).toBe(true)
    expect(algorithmSupportsDirection('mrtree')).toBe(true)
    expect(algorithmSupportsDirection('stress')).toBe(false)
    expect(algorithmSupportsDirection('force')).toBe(false)
    expect(algorithmSupportsDirection('radial')).toBe(false)
    expect(algorithmSupportsDirection('box')).toBe(false)
  })
})
