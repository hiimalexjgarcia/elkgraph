import { describe, expect, it } from 'vitest'
import { computeDragPosition, hasDragged } from './node-drag-controller'

describe('computeDragPosition', () => {
  it('moves a node by the client delta at 100% zoom', () => {
    expect(computeDragPosition(
      { x: 40, y: 20 },
      { x: 100, y: 100 },
      { x: 130, y: 140 },
      1,
    )).toEqual({ x: 70, y: 60 })
  })

  it('divides the client delta by the zoom for a scaled canvas', () => {
    expect(computeDragPosition(
      { x: 40, y: 20 },
      { x: 100, y: 100 },
      { x: 140, y: 120 },
      2,
    )).toEqual({ x: 60, y: 30 })
  })

  it('treats a zero zoom as 1 to avoid dividing by zero', () => {
    expect(computeDragPosition(
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 10, y: 5 },
      0,
    )).toEqual({ x: 10, y: 5 })
  })
})

describe('hasDragged', () => {
  it('is false below the threshold', () => {
    expect(hasDragged({ x: 0, y: 0 }, { x: 2, y: 2 })).toBe(false)
  })

  it('is true once the pointer travels past the threshold', () => {
    expect(hasDragged({ x: 0, y: 0 }, { x: 4, y: 0 })).toBe(true)
  })

  it('honours a custom threshold', () => {
    expect(hasDragged({ x: 0, y: 0 }, { x: 6, y: 0 }, 10)).toBe(false)
  })
})