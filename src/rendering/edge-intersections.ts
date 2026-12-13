import type { Point } from '../graph/graph'
import type { EdgeRoute } from '../layout/elk-layout'

export interface EdgeCrossing {
  sectionIndex: number
  segmentIndex: number
  t: number
  point: Point
}

interface SegmentHit {
  t: number
  u: number
}

const EPSILON = 1e-6
const END_MARGIN = 0.02

function cross(ax: number, ay: number, bx: number, by: number): number {
  return ax * by - ay * bx
}

function segmentIntersection(p1: Point, p2: Point, p3: Point, p4: Point): SegmentHit | null {
  const d1x = p2.x - p1.x
  const d1y = p2.y - p1.y
  const d2x = p4.x - p3.x
  const d2y = p4.y - p3.y
  const denom = cross(d1x, d1y, d2x, d2y)
  if (Math.abs(denom) < EPSILON) {
    return null
  }
  const t = cross(p3.x - p1.x, p3.y - p1.y, d2x, d2y) / denom
  const u = cross(p3.x - p1.x, p3.y - p1.y, d1x, d1y) / denom
  if (t <= END_MARGIN || t >= 1 - END_MARGIN || u <= END_MARGIN || u >= 1 - END_MARGIN) {
    return null
  }
  return { t, u }
}

/**
 * Finds proper crossings between different edges and assigns each crossing to
 * the edge drawn on top (the later route), so only that edge is "lifted".
 */
export function computeEdgeCrossings(routes: EdgeRoute[]): Map<string, EdgeCrossing[]> {
  const crossings = new Map<string, EdgeCrossing[]>()
  for (let i = 0; i < routes.length; i += 1) {
    for (let j = i + 1; j < routes.length; j += 1) {
      const under = routes[i]
      const over = routes[j]
      under.sections.forEach((section) => {
        over.sections.forEach((overSection, sj) => {
          for (let a = 0; a < section.length - 1; a += 1) {
            for (let b = 0; b < overSection.length - 1; b += 1) {
              const hit = segmentIntersection(section[a], section[a + 1], overSection[b], overSection[b + 1])
              if (!hit) {
                continue
              }
              const point = {
                x: overSection[b].x + (overSection[b + 1].x - overSection[b].x) * hit.u,
                y: overSection[b].y + (overSection[b + 1].y - overSection[b].y) * hit.u,
              }
              const list = crossings.get(over.id) ?? []
              list.push({ sectionIndex: sj, segmentIndex: b, t: hit.u, point })
              crossings.set(over.id, list)
            }
          }
        })
      })
    }
  }
  return crossings
}

/**
 * Builds an SVG path for a polyline, inserting a small lifted hop (quadratic
 * bump) at each crossing so the edge appears to pass over the one beneath.
 */
export function buildSectionPath(points: Point[], crossings: EdgeCrossing[], radius = 6): string {
  if (points.length < 2) {
    return ''
  }

  const bySegment = new Map<number, EdgeCrossing[]>()
  for (const crossing of crossings) {
    const list = bySegment.get(crossing.segmentIndex) ?? []
    list.push(crossing)
    bySegment.set(crossing.segmentIndex, list)
  }

  let d = `M ${points[0].x} ${points[0].y}`
  for (let i = 0; i < points.length - 1; i += 1) {
    const from = points[i]
    const to = points[i + 1]
    const dx = to.x - from.x
    const dy = to.y - from.y
    const length = Math.hypot(dx, dy) || 1
    const ux = dx / length
    const uy = dy / length
    // Normal pointing "up" (negative y) for a lifted look.
    let nx = -uy
    let ny = ux
    if (ny > 0 || (Math.abs(ny) < EPSILON && nx < 0)) {
      nx = -nx
      ny = -ny
    }

    const segmentCrossings = (bySegment.get(i) ?? []).sort((a, b) => a.t - b.t)
    let currentX = from.x
    let currentY = from.y
    for (const crossing of segmentCrossings) {
      const beforeX = crossing.point.x - ux * radius
      const beforeY = crossing.point.y - uy * radius
      const afterX = crossing.point.x + ux * radius
      const afterY = crossing.point.y + uy * radius
      // Skip if this hop would overlap the previous one.
      const along = (beforeX - from.x) * ux + (beforeY - from.y) * uy
      const currentAlong = (currentX - from.x) * ux + (currentY - from.y) * uy
      if (along <= currentAlong + 1) {
        continue
      }
      const controlX = crossing.point.x + nx * radius * 1.6
      const controlY = crossing.point.y + ny * radius * 1.6
      d += ` L ${beforeX} ${beforeY} Q ${controlX} ${controlY} ${afterX} ${afterY}`
      currentX = afterX
      currentY = afterY
    }
    d += ` L ${to.x} ${to.y}`
  }
  return d
}