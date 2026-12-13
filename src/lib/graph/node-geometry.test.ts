import { describe, expect, it } from 'vitest'
import {
  findFreeFragmentPosition,
  findFreeNodePosition,
  graphNodeHeight,
  graphNodeWidth,
  nodePositionFromCenter,
  unclampedNodePositionFromCenter,
} from './node-geometry'

describe('nodePositionFromCenter', () => {
  it('converts a centre point to the node top-left', () => {
    expect(nodePositionFromCenter({ x: 200, y: 100 })).toEqual({
      x: 200 - graphNodeWidth / 2,
      y: 100 - graphNodeHeight / 2,
    })
  })

  it('clamps the node to the canvas origin', () => {
    expect(nodePositionFromCenter({ x: 10, y: 10 })).toEqual({ x: 0, y: 0 })
  })
})

describe('unclampedNodePositionFromCenter', () => {
  it('preserves negative coordinates when centred near or left of the origin', () => {
    expect(unclampedNodePositionFromCenter({ x: 10, y: 10 })).toEqual({
      x: 10 - graphNodeWidth / 2,
      y: 10 - graphNodeHeight / 2,
    })
    expect(unclampedNodePositionFromCenter({ x: -50, y: -25 })).toEqual({
      x: -50 - graphNodeWidth / 2,
      y: -25 - graphNodeHeight / 2,
    })
  })
})

describe('findFreeFragmentPosition', () => {
  it('returns the preferred anchor when free, or shifts away from overlapping nodes', () => {
    const occupied = [{ x: 100, y: 100 }, { x: 100, y: 170 }]
    const offsets = [{ x: 0, y: 0 }, { x: 0, y: 70 }]

    expect(findFreeFragmentPosition(occupied, offsets, { x: 250, y: 100 })).toEqual({ x: 250, y: 100 })

    const shifted = findFreeFragmentPosition(occupied, offsets, { x: 100, y: 100 })
    expect(shifted).not.toEqual({ x: 100, y: 100 })
    expect(shifted.x).toBeGreaterThanOrEqual(100 + graphNodeWidth + 20)
  })
})

describe('findFreeNodePosition', () => {
  it('uses the first canvas slot when it is unoccupied', () => {
    expect(findFreeNodePosition([], 600)).toEqual({ x: 16, y: 16 })
  })

  it('chooses a slot that does not overlap existing nodes', () => {
    const occupied = [
      { x: 16, y: 16 },
      { x: 16 + graphNodeWidth + 20, y: 16 },
    ]

    const position = findFreeNodePosition(occupied, 600)

    expect(occupied.some((other) =>
      position.x < other.x + graphNodeWidth + 20
      && position.x + graphNodeWidth + 20 > other.x
      && position.y < other.y + graphNodeHeight + 20
      && position.y + graphNodeHeight + 20 > other.y,
    )).toBe(false)
  })
})
