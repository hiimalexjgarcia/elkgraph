import { describe, expect, it } from 'vitest'
import {
  findIdsIntersectingRect,
  normalizeRect,
  rectsIntersect,
} from './graph-marquee-selection-controller'

describe('marquee selection geometry', () => {
  it('normalizes drag coordinates regardless of drag direction', () => {
    expect(normalizeRect({ x: 100, y: 120 }, { x: 20, y: 40 })).toEqual({
      left: 20,
      top: 40,
      right: 100,
      bottom: 120,
    })
  })

  it('detects rectangle intersections including touching edges', () => {
    const box = { left: 10, top: 10, right: 50, bottom: 50 }
    expect(rectsIntersect(box, { left: 30, top: 30, right: 70, bottom: 70 })).toBe(true)
    expect(rectsIntersect(box, { left: 50, top: 50, right: 80, bottom: 80 })).toBe(true)
    expect(rectsIntersect(box, { left: 51, top: 10, right: 80, bottom: 50 })).toBe(false)
    expect(rectsIntersect(box, { left: 10, top: 51, right: 50, bottom: 80 })).toBe(false)
  })

  it('finds all item IDs whose rectangles intersect the marquee', () => {
    const items = [
      { id: 'n1', rect: { left: 0, top: 0, right: 40, bottom: 20 } },
      { id: 'n2', rect: { left: 60, top: 20, right: 120, bottom: 60 } },
      { id: 'n3', rect: { left: 200, top: 200, right: 240, bottom: 240 } },
    ]

    expect(findIdsIntersectingRect(items, { left: 30, top: 15, right: 80, bottom: 30 })).toEqual([
      'n1',
      'n2',
    ])
  })
})
