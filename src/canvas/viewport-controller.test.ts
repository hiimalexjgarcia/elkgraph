import { afterEach, describe, expect, it, vi } from 'vitest'
import { computeMinimumFitZoom, getPanForZoomAnchor, GraphViewportController, viewportPointToCanvasPoint } from './viewport-controller'

describe('graph viewport transform', () => {
  it('converts viewport positions into canvas coordinates after panning and zooming', () => {
    expect(viewportPointToCanvasPoint(
      { x: 120, y: 90 },
      2,
      { x: 20, y: 10 },
    )).toEqual({ x: 50, y: 40 })
  })

  it('keeps the selected canvas point fixed during zoom', () => {
    const viewportPoint = { x: 140, y: 100 }
    const canvasPoint = { x: 60, y: 40 }
    const pan = getPanForZoomAnchor(viewportPoint, canvasPoint, 1.5)

    expect(viewportPointToCanvasPoint(viewportPoint, 1.5, pan)).toEqual(canvasPoint)
  })
})

describe('computeMinimumFitZoom', () => {
  it('allows full zoom-out for pointer devices regardless of viewport size', () => {
    expect(computeMinimumFitZoom(1440, 900, false)).toBe(0.25)
    expect(computeMinimumFitZoom(390, 844, false)).toBe(0.25)
    expect(computeMinimumFitZoom(852, 393, false)).toBe(0.25)
  })

  it('uses viewport-aware lower bounds for touch devices across phone, landscape, and tablet tiers', () => {
    expect(computeMinimumFitZoom(390, 844, true)).toBe(0.85)
    expect(computeMinimumFitZoom(640, 900, true)).toBe(0.75)
    expect(computeMinimumFitZoom(820, 1180, true)).toBe(0.65)
    expect(computeMinimumFitZoom(1180, 820, true)).toBe(0.65)
    expect(computeMinimumFitZoom(852, 393, true)).toBe(0.55)
  })
})

describe('GraphViewportController resize stability', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('keeps pan and zoom fixed on internal height-only changes and re-fits on window resize', () => {
    let resizeCb: (() => void) | undefined
    vi.stubGlobal('ResizeObserver', class {
      constructor(cb: () => void) {
        resizeCb = cb
      }
      observe(): void {}
      disconnect(): void {}
    })
    const win = { innerWidth: 390, innerHeight: 844, matchMedia: () => ({ matches: false }), clearTimeout: () => {} }
    vi.stubGlobal('window', win)

    const viewport = {
      clientWidth: 390,
      clientHeight: 736,
      addEventListener: () => {},
      removeEventListener: () => {},
    } as unknown as HTMLDivElement
    const surface = { style: {} as Record<string, string> } as unknown as HTMLDivElement
    const canvas = { style: {} as Record<string, string> } as unknown as HTMLDivElement

    const controller = new GraphViewportController(viewport, surface, canvas, () => {}, () => false)
    controller.mount()
    controller.setContentSize(300, 400)
    controller.fitToScreen({ silent: true })
    const initialTransform = canvas.style.transform
    const initialZoom = controller.currentZoom

    // Internal height shrink (e.g., docked selection bar opens) without window resize
    ;(viewport as unknown as { clientHeight: number }).clientHeight = 677
    resizeCb?.()
    expect(canvas.style.transform).toBe(initialTransform)
    expect(controller.currentZoom).toBe(initialZoom)

    // Actual window resize re-fits and updates transform
    win.innerWidth = 600
    win.innerHeight = 900
    ;(viewport as unknown as { clientWidth: number }).clientWidth = 600
    ;(viewport as unknown as { clientHeight: number }).clientHeight = 792
    resizeCb?.()
    expect(canvas.style.transform).not.toBe(initialTransform)

    controller.dispose()
  })
})
