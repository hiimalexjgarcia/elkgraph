import { describe, expect, it } from 'vitest'
import { buildSectionPath, computeEdgeCrossings } from './edge-intersections'
import type { EdgeRoute } from '../layout/elk-layout'

const route = (id: string, points: { x: number; y: number }[]): EdgeRoute => ({
  id,
  sections: [points],
})

describe('computeEdgeCrossings', () => {
  it('assigns a crossing to the edge drawn on top', () => {
    const routes = [
      route('a', [{ x: 0, y: 0 }, { x: 10, y: 10 }]),
      route('b', [{ x: 0, y: 10 }, { x: 10, y: 0 }]),
    ]

    const crossings = computeEdgeCrossings(routes)

    expect(crossings.get('a')).toBeUndefined()
    expect(crossings.get('b')).toHaveLength(1)
    expect(crossings.get('b')?.[0].point).toEqual({ x: 5, y: 5 })
  })

  it('places the crossing at the true intersection (asymmetric)', () => {
    const routes = [
      route('a', [{ x: 0, y: 0 }, { x: 10, y: 0 }]),
      route('b', [{ x: 2, y: -5 }, { x: 2, y: 5 }]),
    ]

    const crossings = computeEdgeCrossings(routes)

    // Intersection is (2, 0): under t=0.2, over u=0.5.
    expect(crossings.get('b')?.[0].point).toEqual({ x: 2, y: 0 })
    expect(crossings.get('b')?.[0].t).toBeCloseTo(0.5)
  })

  it('ignores edges that share an endpoint (no proper crossing)', () => {
    const routes = [
      route('a', [{ x: 0, y: 0 }, { x: 10, y: 0 }]),
      route('b', [{ x: 10, y: 0 }, { x: 10, y: 10 }]),
    ]

    expect(computeEdgeCrossings(routes).size).toBe(0)
  })
})

describe('buildSectionPath', () => {
  it('inserts a lifted hop at a crossing', () => {
    const points = [{ x: 0, y: 10 }, { x: 10, y: 0 }]
    const d = buildSectionPath(points, [{ sectionIndex: 0, segmentIndex: 0, t: 0.5, point: { x: 5, y: 5 } }])

    expect(d).toContain('Q')
    expect(d.startsWith('M 0 10')).toBe(true)
  })

  it('renders a plain polyline when there are no crossings', () => {
    const points = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }]
    const d = buildSectionPath(points, [])

    expect(d).toBe('M 0 0 L 10 0 L 10 10')
  })
})