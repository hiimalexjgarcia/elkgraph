import { afterEach, describe, expect, it, vi } from 'vitest'
import { Graph } from '../graph/graph'
import { computePopoverPosition, GraphNodeDetailsPopover } from './node-details-popover'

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

describe('GraphNodeDetailsPopover', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('renders optional extra content and opens on touch taps even when matchMedia reports pointer: fine', () => {
    class FakeTarget {
      listeners = new Map<string, Array<(event: unknown) => void>>()
      addEventListener(type: string, cb: (event: unknown) => void): void {
        const list = this.listeners.get(type) ?? []
        list.push(cb)
        this.listeners.set(type, list)
      }
      dispatch(type: string, event: unknown): void {
        for (const cb of this.listeners.get(type) ?? []) {
          cb(event)
        }
      }
    }

    const extraEl = Object.assign(new FakeTarget(), {
      hidden: true,
      children: [] as unknown[],
      replaceChildren(...nodes: unknown[]) {
        this.children = nodes
      },
    })
    const subtitleEl = { textContent: '', hidden: true }
    const labelEl = { textContent: '' }
    const closeEl = new FakeTarget()
    const editEl = new FakeTarget()
    const panel = Object.assign(new FakeTarget(), {
      className: '',
      hidden: true,
      style: {} as Record<string, string>,
      offsetWidth: 160,
      offsetHeight: 120,
      setAttribute: () => {},
      contains: () => false,
      remove: () => {},
      querySelector: (selector: string) => {
        if (selector === '.graph-node-details__subtitle') return subtitleEl
        if (selector === '.graph-node-details__label') return labelEl
        if (selector === '.graph-node-details__extra') return extraEl
        if (selector === '.graph-node-details__close') return closeEl
        if (selector === '.graph-node-details__edit') return editEl
        return null
      },
    })

    const nodeEl = {
      id: 'a',
      isConnected: true,
      classList: { contains: (cls: string) => cls === 'graph-node-label-truncated' },
      getBoundingClientRect: () => ({ left: 100, top: 100, width: 100, height: 50, bottom: 150 }),
      focus: () => {},
      editLabel: () => {},
    }
    class FakeElement {
      closest(selector: string) {
        if (selector === '.graph-node-label') return this
        if (selector === 'graph-node') return nodeEl
        return null
      }
    }

    const container = new FakeTarget()
    const host = Object.assign(new FakeTarget(), {
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 600, height: 400, bottom: 400 }),
      appendChild: () => {},
    })
    const doc = Object.assign(new FakeTarget(), {
      activeElement: null,
      createElement: () => panel,
    })

    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) })
    vi.stubGlobal('document', doc)
    vi.stubGlobal('Element', FakeElement)
    vi.stubGlobal('Node', FakeElement)

    const renderExtra = vi.fn((containerEl: HTMLElement) => {
      ;(containerEl as unknown as typeof extraEl).replaceChildren('slider')
    })

    const popover = new GraphNodeDetailsPopover({
      graph: new Graph([{ id: 'a', label: 'Long truncated node label' }], []),
      container: container as unknown as HTMLElement,
      host: host as unknown as HTMLElement,
      getDetails: () => ({ subtitle: 'Ready', renderExtra }),
    })
    popover.mount()

    container.dispatch('pointerdown', { pointerType: 'touch' })
    container.dispatch('click', { target: new FakeElement() })

    expect(panel.hidden).toBe(false)
    expect(extraEl.hidden).toBe(false)
    expect(renderExtra).toHaveBeenCalledWith(extraEl)
    expect(extraEl.children).toEqual(['slider'])
    popover.dispose()
  })
})
