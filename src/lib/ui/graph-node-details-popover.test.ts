import { describe, expect, it } from 'vitest'
import { computePopoverPosition } from './graph-node-details-popover'

describe('computePopoverPosition', () => {
  const host = { left: 100, top: 50, width: 400, height: 300, bottom: 350 }
  const popover = { width: 160, height: 80 }

  it('centers the popover below the anchor when space permits', () => {
    const anchor = { left: 250, top: 120, width: 100, height: 50, bottom: 170 }
    // Anchor center in host coords: (250 - 100) + 50 = 200; left = 200 - 80 = 120
    // Top below anchor: (170 - 50) + 8 = 128
    expect(computePopoverPosition(host, anchor, popover)).toEqual({
      left: 120,
      top: 128,
    })
  })

  it('clamps horizontally to the left and right host margins', () => {
    const nearLeft = { left: 102, top: 120, width: 40, height: 40, bottom: 160 }
    expect(computePopoverPosition(host, nearLeft, popover).left).toBe(8)

    const nearRight = { left: 460, top: 120, width: 40, height: 40, bottom: 160 }
    // maxLeft = 400 - 160 - 8 = 232
    expect(computePopoverPosition(host, nearRight, popover).left).toBe(232)
  })

  it('flips above the anchor when placing below would overflow the host bottom', () => {
    const nearBottom = { left: 250, top: 270, width: 100, height: 50, bottom: 320 }
    // Anchor top in host coords = 220 -> 220 - 80 - 8 = 132
    expect(computePopoverPosition(host, nearBottom, popover)).toEqual({
      left: 120,
      top: 132,
    })
  })

  it('clamps to the top margin when the host is shorter than the popover', () => {
    const shortHost = { left: 0, top: 0, width: 300, height: 70, bottom: 70 }
    const anchor = { left: 100, top: 10, width: 100, height: 50, bottom: 60 }
    expect(computePopoverPosition(shortHost, anchor, popover)).toEqual({
      left: 70,
      top: 8,
    })
  })

  it('respects a custom margin', () => {
    const anchor = { left: 100, top: 50, width: 40, height: 30, bottom: 80 }
    expect(computePopoverPosition(host, anchor, popover, 16)).toEqual({
      left: 16,
      top: 46,
    })
  })
})
