import type { GraphPosition, Point } from '../graph/graph'
import { isGraphElementAtPoint, isInteractivePath, isViewportOverlayPath } from '../dom/interaction'

export function viewportPointToCanvasPoint(
  point: GraphPosition,
  zoom: number,
  pan: GraphPosition,
): GraphPosition {
  return {
    x: (point.x - pan.x) / zoom,
    y: (point.y - pan.y) / zoom,
  }
}

export function getPanForZoomAnchor(
  viewportPoint: GraphPosition,
  canvasPoint: GraphPosition,
  zoom: number,
): GraphPosition {
  return {
    x: viewportPoint.x - canvasPoint.x * zoom,
    y: viewportPoint.y - canvasPoint.y * zoom,
  }
}

interface PinchStart {
  distance: number
  zoom: number
  contentPoint: GraphPosition
}

const minimumZoom = 0.25
const maximumZoom = 2.5
const minimumTouchFitZoomCompact = 0.85
const minimumTouchFitZoomNarrow = 0.75
const minimumTouchFitZoomTablet = 0.65
const minimumTouchFitZoomLandscape = 0.55
const wheelZoomFactor = 1.1
const buttonZoomFactor = 1.2
const fitViewportPadding = 24
const panMoveThresholdPx = 8

/**
 * Compute the lower zoom bound for `fitToScreen()`. Pointer layouts can fit
 * all the way down to `0.25`, while touch layouts balance legibility with
 * avoiding clipped graphs across phones, tablets, and short landscape screens.
 */
export function computeMinimumFitZoom(
  viewportWidth: number,
  viewportHeight: number,
  isTouch: boolean,
): number {
  if (!isTouch) {
    return minimumZoom
  }
  if (viewportHeight > 0 && viewportHeight <= 500 && viewportWidth > viewportHeight) {
    return minimumTouchFitZoomLandscape
  }
  if (viewportWidth > 0 && viewportWidth < 576) {
    return minimumTouchFitZoomCompact
  }
  if (viewportWidth > 0 && viewportWidth < 768) {
    return minimumTouchFitZoomNarrow
  }
  return minimumTouchFitZoomTablet
}

function defaultIsTouchMode(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(pointer: coarse)').matches
    : false
}

export class GraphViewportController {
  private readonly pointers = new Map<number, Point>()
  private readonly isTouchMode: () => boolean
  private zoom = 1
  private pan: Point = { x: 0, y: 0 }
  private contentOrigin: Point = { x: 0, y: 0 }
  private contentWidth = 0
  private contentHeight = 0
  private panPointerId?: number
  private panStart?: { point: Point; pan: Point }
  private panMoved = false
  private suppressClick = false
  private suppressClickTimer?: number
  private pinchStart?: PinchStart
  private resizeObserver?: ResizeObserver
  private hasManualViewChange = false
  private lastViewportWidth = 0
  private lastViewportHeight = 0
  private lastWindowWidth = 0
  private lastWindowHeight = 0
  private mounted = false
  private disposed = false

  private readonly pointerDownListener = (event: PointerEvent): void => this.handlePointerDown(event)
  private readonly pointerMoveListener = (event: PointerEvent): void => this.handlePointerMove(event)
  private readonly pointerEndListener = (event: PointerEvent): void => this.handlePointerEnd(event)
  private readonly clickListener = (event: MouseEvent): void => {
    if (!this.suppressClick) {
      return
    }

    this.suppressClick = false
    window.clearTimeout(this.suppressClickTimer)
    this.suppressClickTimer = undefined
    event.preventDefault()
    event.stopPropagation()
    event.stopImmediatePropagation()
  }
  private readonly wheelListener = (event: WheelEvent): void => {
    if (isViewportOverlayPath(event.composedPath())) {
      return
    }
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault()
      this.zoomAt(this.zoom * (event.deltaY < 0 ? wheelZoomFactor : 1 / wheelZoomFactor), event.clientX, event.clientY)
      return
    }
    event.preventDefault()
    const scale = event.deltaMode === 1
      ? 16
      : event.deltaMode === 2
        ? this.viewport.clientHeight || 400
        : 1
    this.pan = {
      x: this.pan.x - event.deltaX * scale,
      y: this.pan.y - event.deltaY * scale,
    }
    this.hasManualViewChange = true
    this.updateTransform()
  }
  private readonly resizeListener = (): void => this.handleViewportResize()

  constructor(
    private readonly viewport: HTMLDivElement,
    private readonly surface: HTMLDivElement,
    private readonly canvas: HTMLDivElement,
    private readonly onZoomChange: (zoom: number, options?: { silent?: boolean }) => void,
    isTouchMode: () => boolean = defaultIsTouchMode,
  ) {
    this.isTouchMode = isTouchMode
  }

  mount(): void {
    if (this.disposed) {
      throw new Error('Cannot mount a disposed graph viewport')
    }
    if (this.mounted) {
      return
    }
    this.mounted = true
    this.lastViewportWidth = this.viewport.clientWidth
    this.lastViewportHeight = this.viewport.clientHeight
    this.lastWindowWidth = typeof window !== 'undefined' ? window.innerWidth : 0
    this.lastWindowHeight = typeof window !== 'undefined' ? window.innerHeight : 0
    this.viewport.addEventListener('pointerdown', this.pointerDownListener)
    this.viewport.addEventListener('pointermove', this.pointerMoveListener)
    this.viewport.addEventListener('pointerup', this.pointerEndListener)
    this.viewport.addEventListener('pointercancel', this.pointerEndListener)
    this.viewport.addEventListener('lostpointercapture', this.pointerEndListener)
    this.viewport.addEventListener('click', this.clickListener, true)
    this.viewport.addEventListener('wheel', this.wheelListener, { passive: false })
    this.resizeObserver = new ResizeObserver(this.resizeListener)
    this.resizeObserver.observe(this.viewport)
    this.updateSurfaceSize()
  }

  dispose(): void {
    if (this.disposed) {
      return
    }
    this.disposed = true
    this.resizeObserver?.disconnect()
    this.resizeObserver = undefined
    this.viewport.removeEventListener('pointerdown', this.pointerDownListener)
    this.viewport.removeEventListener('pointermove', this.pointerMoveListener)
    this.viewport.removeEventListener('pointerup', this.pointerEndListener)
    this.viewport.removeEventListener('pointercancel', this.pointerEndListener)
    this.viewport.removeEventListener('lostpointercapture', this.pointerEndListener)
    this.viewport.removeEventListener('click', this.clickListener, true)
    this.viewport.removeEventListener('wheel', this.wheelListener)
    window.clearTimeout(this.suppressClickTimer)
    this.pointers.forEach((_, pointerId) => {
      if (this.viewport.hasPointerCapture(pointerId)) {
        this.viewport.releasePointerCapture(pointerId)
      }
    })
    this.pointers.clear()
    this.panPointerId = undefined
    this.panStart = undefined
    this.panMoved = false
    this.suppressClick = false
    this.pinchStart = undefined
  }

  get currentZoom(): number {
    return this.zoom
  }

  /**
   * Swallow the next synthesized click. Used after a node drag so the click
   * that follows the pointer sequence is not mistaken for a tap/selection.
   */
  suppressClickOnce(): void {
    this.suppressNextClick()
  }

  private suppressNextClick(): void {
    this.suppressClick = true
    window.clearTimeout(this.suppressClickTimer)
    this.suppressClickTimer = window.setTimeout(() => {
      this.suppressClick = false
      this.suppressClickTimer = undefined
    }, 0)
  }

  setContentSize(width: number, height: number, origin: Point = { x: 0, y: 0 }): void {
    this.contentWidth = width
    this.contentHeight = height
    this.contentOrigin = origin
    this.updateSurfaceSize()
  }

  canvasPointFromClient(clientX: number, clientY: number): GraphPosition | undefined {
    const bounds = this.viewport.getBoundingClientRect()
    if (
      clientX < bounds.left
      || clientX > bounds.right
      || clientY < bounds.top
      || clientY > bounds.bottom
    ) {
      return undefined
    }

    return viewportPointToCanvasPoint({
      x: clientX - bounds.left - this.viewport.clientLeft,
      y: clientY - bounds.top - this.viewport.clientTop,
    }, this.zoom, this.pan)
  }

  zoomIn(): void {
    const center = this.viewportCenter()
    this.zoomAt(this.zoom * buttonZoomFactor, center.x, center.y)
  }

  zoomOut(): void {
    const center = this.viewportCenter()
    this.zoomAt(this.zoom / buttonZoomFactor, center.x, center.y)
  }

  fitToScreen(options: { silent?: boolean } = {}): void {
    const boundsWidth = this.contentWidth - this.contentOrigin.x
    const boundsHeight = this.contentHeight - this.contentOrigin.y
    if (boundsWidth <= 0 || boundsHeight <= 0) {
      return
    }

    const scale = Math.min(
      (this.viewport.clientWidth - fitViewportPadding) / boundsWidth,
      (this.viewport.clientHeight - fitViewportPadding) / boundsHeight,
      1,
    )
    const lowerBound = computeMinimumFitZoom(
      this.viewport.clientWidth,
      this.viewport.clientHeight,
      this.isTouchMode(),
    )
    this.zoom = Math.max(lowerBound, Math.min(maximumZoom, scale))
    const centerX = this.contentOrigin.x + boundsWidth / 2
    const centerY = this.contentOrigin.y + boundsHeight / 2
    this.pan = {
      x: this.viewport.clientWidth / 2 - centerX * this.zoom,
      y: this.viewport.clientHeight / 2 - centerY * this.zoom,
    }
    this.hasManualViewChange = false
    this.updateView(options)
  }

  private handlePointerDown(event: PointerEvent): void {
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return
    }
    if (event.shiftKey && event.pointerType !== 'touch') {
      return
    }
    const path = event.composedPath()
    if (isInteractivePath(path) || isViewportOverlayPath(path)) {
      return
    }

    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (this.pointers.size === 1 && this.isEmptyCanvasPoint(event.clientX, event.clientY)) {
      this.panPointerId = event.pointerId
      this.panStart = {
        point: { x: event.clientX, y: event.clientY },
        pan: { ...this.pan },
      }
      this.panMoved = false
    } else if (this.pointers.size === 2) {
      this.startPinch()
      this.pointers.forEach((_, pointerId) => this.viewport.setPointerCapture(pointerId))
    }
  }

  private handlePointerMove(event: PointerEvent): void {
    if (!this.pointers.has(event.pointerId)) {
      return
    }

    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (this.pinchStart && this.pointers.size >= 2) {
      const [first, second] = Array.from(this.pointers.values())
      const distance = Math.hypot(second.x - first.x, second.y - first.y)
      if (distance > 0) {
        const center = this.pointerCenter(first, second)
        const zoom = this.pinchStart.zoom * distance / this.pinchStart.distance
        this.setZoom(zoom, center.x, center.y, this.pinchStart.contentPoint)
      }
    } else if (event.pointerId === this.panPointerId && this.panStart) {
      const moved = Math.hypot(
        event.clientX - this.panStart.point.x,
        event.clientY - this.panStart.point.y,
      ) > panMoveThresholdPx
      if (moved) {
        this.panMoved = true
        this.hasManualViewChange = true
        if (!this.viewport.hasPointerCapture(event.pointerId)) {
          this.viewport.setPointerCapture(event.pointerId)
        }
      }
      this.pan = {
        x: this.panStart.pan.x + event.clientX - this.panStart.point.x,
        y: this.panStart.pan.y + event.clientY - this.panStart.point.y,
      }
      this.updateTransform()
    }
  }

  private handlePointerEnd(event: PointerEvent): void {
    if (!this.pointers.has(event.pointerId)) {
      return
    }

    if (event.pointerId === this.panPointerId && this.panMoved) {
      this.suppressNextClick()
    }

    this.pointers.delete(event.pointerId)
    this.panPointerId = undefined
    this.panStart = undefined
    this.panMoved = false
    if (this.pointers.size < 2) {
      this.pinchStart = undefined
    }
  }

  private startPinch(): void {
    const [first, second] = Array.from(this.pointers.values())
    const distance = Math.hypot(second.x - first.x, second.y - first.y)
    if (distance === 0) {
      return
    }

    const center = this.pointerCenter(first, second)
    this.pinchStart = {
      distance,
      zoom: this.zoom,
      contentPoint: viewportPointToCanvasPoint(center, this.zoom, this.pan),
    }
    this.panPointerId = undefined
    this.panStart = undefined
    this.panMoved = false
  }

  /** Midpoint of two pointers, in viewport-local coordinates. */
  private pointerCenter(first: Point, second: Point): Point {
    const bounds = this.viewport.getBoundingClientRect()
    return {
      x: (first.x + second.x) / 2 - bounds.left - this.viewport.clientLeft,
      y: (first.y + second.y) / 2 - bounds.top - this.viewport.clientTop,
    }
  }

  private zoomAt(zoom: number, clientX: number, clientY: number): void {
    const bounds = this.viewport.getBoundingClientRect()
    const centerX = clientX - bounds.left - this.viewport.clientLeft
    const centerY = clientY - bounds.top - this.viewport.clientTop
    const contentPoint = viewportPointToCanvasPoint({ x: centerX, y: centerY }, this.zoom, this.pan)
    this.setZoom(zoom, centerX, centerY, contentPoint)
  }

  private setZoom(
    zoom: number,
    centerX: number,
    centerY: number,
    contentPoint: GraphPosition,
  ): void {
    this.hasManualViewChange = true
    this.zoom = Math.max(minimumZoom, Math.min(maximumZoom, zoom))
    this.pan = getPanForZoomAnchor({ x: centerX, y: centerY }, contentPoint, this.zoom)
    this.updateView()
  }

  private updateView(options: { silent?: boolean } = {}): void {
    this.updateSurfaceSize()
    this.updateTransform()
    this.onZoomChange(this.zoom, options)
  }

  private handleViewportResize(): void {
    const width = this.viewport.clientWidth
    const height = this.viewport.clientHeight
    const winWidth = typeof window !== 'undefined' ? window.innerWidth : 0
    const winHeight = typeof window !== 'undefined' ? window.innerHeight : 0
    if (width > 0 && height > 0 && (width !== this.lastViewportWidth || height !== this.lastViewportHeight)) {
      const prevWidth = this.lastViewportWidth
      const prevHeight = this.lastViewportHeight
      const windowResized = winWidth !== this.lastWindowWidth || winHeight !== this.lastWindowHeight
      this.lastViewportWidth = width
      this.lastViewportHeight = height
      this.lastWindowWidth = winWidth
      this.lastWindowHeight = winHeight
      // Internal vertical chrome changes (such as the docked selection bar
      // opening or closing) must not re-fit or shift nodes under the user's pointer.
      if (!windowResized && prevWidth > 0 && width === prevWidth) {
        this.updateSurfaceSize()
        return
      }
      if (!this.hasManualViewChange && this.contentWidth > 0) {
        this.fitToScreen({ silent: true })
        return
      }
      if (prevWidth > 0 && prevHeight > 0) {
        this.pan = {
          x: this.pan.x + (width - prevWidth) / 2,
          y: this.pan.y + (height - prevHeight) / 2,
        }
        this.updateTransform()
      }
    }
    this.updateSurfaceSize()
  }

  private updateTransform(): void {
    this.canvas.style.transform = `translate(${this.pan.x}px, ${this.pan.y}px) scale(${this.zoom})`
  }

  private updateSurfaceSize(): void {
    const width = Math.max(0, this.contentWidth)
    const height = Math.max(0, this.contentHeight)
    this.canvas.style.width = `${width}px`
    this.canvas.style.height = `${height}px`
    this.surface.style.width = `${Math.max(width * this.zoom, this.viewport.clientWidth)}px`
    this.surface.style.height = `${Math.max(height * this.zoom, this.viewport.clientHeight)}px`
  }

  private isEmptyCanvasPoint(clientX: number, clientY: number): boolean {
    return !isGraphElementAtPoint(clientX, clientY)
  }

  private viewportCenter(): Point {
    const bounds = this.viewport.getBoundingClientRect()
    return {
      x: bounds.left + this.viewport.clientLeft + this.viewport.clientWidth / 2,
      y: bounds.top + this.viewport.clientTop + this.viewport.clientHeight / 2,
    }
  }
}
