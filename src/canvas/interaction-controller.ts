import type { Graph } from '../graph/graph'
import { isInteractivePath, nodeFromPathOrPoint } from '../dom/interaction'
import { defaultNodeAriaLabel } from './scene-renderer'

/**
 * Node-level interaction wiring: focus management and label edits.
 *
 * Connection endpoints are plain CSS dots (see `connection-controller`).
 * This controller owns focus and label edits only.
 */
export class GraphInteractionController {
  private mounted = false
  private disposed = false

  private readonly focusNodePointerDown = (event: PointerEvent): void => {
    if (event.button === 0) {
      this.focusNodeAtEvent(event)
    }
  }
  private readonly focusNodeClick = (event: MouseEvent): void => this.focusNodeAtEvent(event)

  constructor(
    private readonly container: HTMLDivElement,
    private readonly graph: Graph,
    private readonly onLabelChange?: (node: HTMLElementTagNameMap['graph-node'], id: string) => void,
  ) {}

  mount(): void {
    if (this.disposed) {
      throw new Error('Cannot mount a disposed graph interaction controller')
    }
    if (this.mounted) {
      return
    }
    this.mounted = true
    this.container.addEventListener('pointerdown', this.focusNodePointerDown, true)
    this.container.addEventListener('click', this.focusNodeClick, true)
  }

  attachNode(node: HTMLElementTagNameMap['graph-node'], id: string): void {
    node.addEventListener('label-change', ({ detail }) => {
      this.graph.updateNodeLabel(id, detail.label)
      if (this.onLabelChange) {
        this.onLabelChange(node, id)
      } else {
        // Label edits do not trigger a render, so keep the accessible name in
        // sync with the same format the scene renderer uses.
        node.setAttribute('aria-label', defaultNodeAriaLabel({ id, label: detail.label }))
        node.syncLabelTruncation()
      }
    })
  }

  dispose(): void {
    if (this.disposed) {
      return
    }
    this.disposed = true
    this.container.removeEventListener('pointerdown', this.focusNodePointerDown, true)
    this.container.removeEventListener('click', this.focusNodeClick, true)
  }

  private focusNodeAtEvent(event: MouseEvent): void {
    if (event.shiftKey) {
      return
    }
    const path = event.composedPath()
    if (isInteractivePath(path)) {
      return
    }

    const node = nodeFromPathOrPoint(path, this.container, event.clientX, event.clientY)
    if (node) {
      requestAnimationFrame(() => {
        if (node.isConnected && !(node.shadowRoot?.activeElement instanceof HTMLInputElement)) {
          node.focus()
        }
      })
    }
  }
}