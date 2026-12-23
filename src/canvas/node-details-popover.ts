import type { Graph, GraphNode } from '../graph/graph'
import type { GraphNodeElement } from './node-element'

const defaultTouchQuery = '(hover: none), (pointer: coarse)'

export interface RectLike {
  left: number
  top: number
  width: number
  height: number
  bottom: number
}

export interface SizeLike {
  width: number
  height: number
}

export interface PopoverPosition {
  left: number
  top: number
}

/**
 * Compute host-relative coordinates for a popover anchored below `anchorBounds`,
 * centered horizontally and flipped above when the bottom edge would overflow.
 */
export function computePopoverPosition(
  hostBounds: RectLike,
  anchorBounds: RectLike,
  popoverSize: SizeLike,
  margin = 8,
): PopoverPosition {
  const maxLeft = Math.max(margin, hostBounds.width - popoverSize.width - margin)
  const maxTop = Math.max(margin, hostBounds.height - popoverSize.height - margin)
  const left = Math.min(
    maxLeft,
    Math.max(
      margin,
      anchorBounds.left - hostBounds.left + anchorBounds.width / 2 - popoverSize.width / 2,
    ),
  )
  let top = anchorBounds.bottom - hostBounds.top + margin
  if (top + popoverSize.height > hostBounds.height - margin) {
    top = anchorBounds.top - hostBounds.top - popoverSize.height - margin
  }
  return {
    left,
    top: Math.min(maxTop, Math.max(margin, top)),
  }
}

export interface NodeDetailsContent {
  /** Optional status or metadata shown in the card header. */
  subtitle?: string
  /** Optional accessible dialog name (defaults to `"Node details"`). */
  ariaLabel?: string
  /** Optional callback to render interactive extra controls (e.g., sliders/checkboxes) inside the card. */
  renderExtra?: (container: HTMLElement) => void
}

export interface GraphNodeDetailsPopoverOptions<TNode extends GraphNode = GraphNode> {
  graph: Graph<TNode>
  container: HTMLElement
  host: HTMLElement
  getDetails?: (node: TNode, graph: Graph<TNode>) => NodeDetailsContent
  touchMediaQuery?: string
}

function createDetailsPanel(): HTMLDivElement {
  const panel = document.createElement('div')
  panel.className = 'graph-node-details'
  panel.hidden = true
  panel.setAttribute('role', 'dialog')
  panel.setAttribute('aria-label', 'Node details')
  panel.innerHTML = `
    <div class="graph-node-details__header">
      <span class="graph-node-details__subtitle small text-secondary" hidden></span>
      <button type="button" class="graph-node-details__close" aria-label="Close details">
        <span aria-hidden="true">&times;</span>
      </button>
    </div>
    <p class="graph-node-details__label"></p>
    <div class="graph-node-details__extra" hidden></div>
    <button type="button" class="graph-node-details__edit">Edit label</button>
  `
  return panel
}

/**
 * Node details popover for `<graph-node>` elements whose label is clipped or
 * when inspected explicitly from the contextual selection bar / shortcut.
 */
export class GraphNodeDetailsPopover<TNode extends GraphNode = GraphNode> {
  private readonly touchQuery: string
  private listeners?: AbortController
  private panel?: HTMLDivElement
  private trigger?: GraphNodeElement
  private lastPointerType?: string
  private disposed = false

  constructor(private readonly options: GraphNodeDetailsPopoverOptions<TNode>) {
    this.touchQuery = options.touchMediaQuery ?? defaultTouchQuery
  }

  mount(): void {
    if (this.disposed) {
      throw new Error('Cannot mount a disposed graph node details popover')
    }
    if (this.listeners) {
      return
    }

    const listeners = new AbortController()
    this.listeners = listeners
    const { container, host } = this.options

    container.addEventListener('pointerdown', (event) => {
      this.lastPointerType = event.pointerType
    }, { capture: true, signal: listeners.signal })
    container.addEventListener('graph-rendered', () => this.hide(), { signal: listeners.signal })
    container.addEventListener('label-edit-start', () => this.hide(), { signal: listeners.signal })
    // Tapping a clipped label reveals the full text instead of relying on
    // hover tooltips (including on touchscreen laptops with fine primary pointers).
    container.addEventListener('click', (event) => this.handleContainerClick(event), {
      signal: listeners.signal,
    })
    host.addEventListener('wheel', () => this.hide(), { signal: listeners.signal, passive: true })
    document.addEventListener('pointerdown', (event) => {
      const panel = this.panel
      if (!panel || panel.hidden) {
        return
      }
      if (event.target instanceof Node && panel.contains(event.target)) {
        return
      }
      this.hide()
    }, { capture: true, signal: listeners.signal })
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        this.hide()
      }
    }, { signal: listeners.signal })
  }

  show(element: GraphNodeElement): void {
    if (this.disposed) {
      return
    }
    const node = this.options.graph.getNode(element.id)
    if (!node) {
      return
    }

    const panel = this.ensurePanel()
    const details = this.options.getDetails?.(node, this.options.graph)
    panel.setAttribute('aria-label', details?.ariaLabel ?? 'Node details')

    const subtitleElement = panel.querySelector<HTMLElement>('.graph-node-details__subtitle')
    if (subtitleElement) {
      const subtitle = details?.subtitle ?? ''
      subtitleElement.textContent = subtitle
      subtitleElement.hidden = subtitle.length === 0
    }

    const labelElement = panel.querySelector<HTMLElement>('.graph-node-details__label')
    if (labelElement) {
      labelElement.textContent = node.label
    }

    const extraElement = panel.querySelector<HTMLElement>('.graph-node-details__extra')
    if (extraElement) {
      extraElement.replaceChildren()
      if (details?.renderExtra) {
        extraElement.hidden = false
        details.renderExtra(extraElement)
      } else {
        extraElement.hidden = true
      }
    }

    this.trigger = element
    panel.hidden = false
    const position = computePopoverPosition(
      this.options.host.getBoundingClientRect(),
      element.getBoundingClientRect(),
      { width: panel.offsetWidth, height: panel.offsetHeight },
    )
    panel.style.left = `${position.left}px`
    panel.style.top = `${position.top}px`
  }

  hide(restoreFocus = true): void {
    const panel = this.panel
    if (!panel || panel.hidden) {
      return
    }
    const focusWasInside = panel.contains(document.activeElement)
    panel.hidden = true
    const trigger = this.trigger
    this.trigger = undefined
    if (restoreFocus && focusWasInside && trigger?.isConnected) {
      trigger.focus()
    }
  }

  dispose(): void {
    if (this.disposed) {
      return
    }
    this.disposed = true
    this.listeners?.abort()
    this.listeners = undefined
    this.panel?.remove()
    this.panel = undefined
    this.trigger = undefined
  }

  private handleContainerClick(event: MouseEvent): void {
    const isTouchTap = this.lastPointerType === 'touch'
    this.lastPointerType = undefined
    if (!isTouchTap && !window.matchMedia(this.touchQuery).matches) {
      return
    }
    const target = event.target
    if (!(target instanceof Element)) {
      return
    }
    const label = target.closest('.graph-node-label')
    const node = label?.closest('graph-node')
    if (!label || !node || !node.classList.contains('graph-node-label-truncated')) {
      return
    }
    this.show(node as GraphNodeElement)
  }

  private ensurePanel(): HTMLDivElement {
    if (this.panel) {
      return this.panel
    }

    const panel = createDetailsPanel()
    panel.querySelector('.graph-node-details__close')?.addEventListener('click', () => this.hide())
    panel.querySelector('.graph-node-details__edit')?.addEventListener('click', () => {
      const trigger = this.trigger
      this.hide(false)
      trigger?.editLabel()
    })
    // Taps on the card must not pan the canvas or clear the selection.
    panel.addEventListener('pointerdown', (event) => event.stopPropagation())
    panel.addEventListener('click', (event) => event.stopPropagation())
    this.options.host.appendChild(panel)
    this.panel = panel
    return panel
  }
}
