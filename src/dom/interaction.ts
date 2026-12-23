/**
 * Framework-free DOM event-path predicates and element lookup helpers shared
 * by the canvas and editor layers.
 */

export type GraphNodeElement = HTMLElementTagNameMap['graph-node']

const nonTextInputTypes = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
])

/** Elements that count as "the graph" or viewport overlays for hit-testing empty canvas space. */
const GRAPH_ELEMENT_SELECTOR = 'graph-node, .graph-endpoint, .graph-edges path[data-edge-id], .graph-zoom-hud, .graph-empty-state, .graph-node-details, .graph-shortcuts'

const VIEWPORT_OVERLAY_CLASSES = ['graph-zoom-hud', 'graph-empty-state', 'graph-node-details', 'graph-shortcuts'] as const

/** True when the event path targets a text-entry field (text input/textarea/contenteditable). */
export function isEditablePath(path: EventTarget[]): boolean {
  return path.some((entry) => {
    if (typeof HTMLInputElement !== 'undefined' && entry instanceof HTMLInputElement) {
      return !nonTextInputTypes.has((entry.type || 'text').toLowerCase())
    }
    if (typeof HTMLTextAreaElement !== 'undefined' && entry instanceof HTMLTextAreaElement) {
      return true
    }
    return typeof HTMLElement !== 'undefined' && entry instanceof HTMLElement && entry.isContentEditable
  })
}

/**
 * True when the event path targets a control that handles its own activation,
 * such as a checkbox inside a node's light DOM. Label-edit, selection, drag,
 * and context-menu gestures should not fire when one of these is the target.
 */
export function isInteractivePath(path: EventTarget[]): boolean {
  return path.some((entry) => {
    if ((typeof HTMLInputElement !== 'undefined' && entry instanceof HTMLInputElement)
      || (typeof HTMLTextAreaElement !== 'undefined' && entry instanceof HTMLTextAreaElement)
      || (typeof HTMLSelectElement !== 'undefined' && entry instanceof HTMLSelectElement)
      || (typeof HTMLButtonElement !== 'undefined' && entry instanceof HTMLButtonElement)
      || (typeof HTMLAnchorElement !== 'undefined' && entry instanceof HTMLAnchorElement)) {
      return true
    }
    if (typeof HTMLElement === 'undefined' || !(entry instanceof HTMLElement)) {
      return false
    }
    return entry.isContentEditable || entry.dataset?.graphEdit === 'ignore'
  })
}

/**
 * True when the event path crosses a floating viewport overlay (zoom HUD,
 * empty-state card, or node-details popover) rather than canvas content.
 */
export function isViewportOverlayPath(path: EventTarget[]): boolean {
  return path.some((entry) => {
    if (typeof HTMLElement === 'undefined' || !(entry instanceof HTMLElement)) {
      return false
    }
    return VIEWPORT_OVERLAY_CLASSES.some((className) => entry.classList?.contains(className))
  })
}

/** The graph-node element on an event path, if any (pierces shadow DOM). */
export function nodeFromPath(path: EventTarget[]): GraphNodeElement | undefined {
  return path.find(
    (target): target is GraphNodeElement =>
      target instanceof HTMLElement && target.localName === 'graph-node',
  )
}

/** The edge path element on an event path, if any. */
export function edgeFromPath(path: EventTarget[]): SVGPathElement | undefined {
  return path.find(
    (target): target is SVGPathElement =>
      target instanceof SVGPathElement && target.dataset.edgeId !== undefined,
  )
}

/** The connection handle (endpoint dot) on an event path, if any. */
export function endpointFromPath(path: EventTarget[]): HTMLElement | undefined {
  return path.find(
    (target): target is HTMLElement =>
      target instanceof HTMLElement && target.classList.contains('graph-endpoint'),
  )
}

/** The graph-node element whose bounding box contains the given client point. */
export function nodeAtPoint(container: ParentNode, x: number, y: number): GraphNodeElement | undefined {
  return Array.from(container.querySelectorAll<GraphNodeElement>('graph-node'))
    .find((node) => {
      const bounds = node.getBoundingClientRect()
      return x >= bounds.left && x <= bounds.right && y >= bounds.top && y <= bounds.bottom
    })
}

/** The node targeted by an event, falling back to a hit-test at its client point. */
export function nodeFromPathOrPoint(
  path: EventTarget[],
  container: ParentNode,
  x: number,
  y: number,
): GraphNodeElement | undefined {
  return nodeFromPath(path) ?? nodeAtPoint(container, x, y)
}

/** True when the topmost element at the client point is (inside) a graph element. */
export function isGraphElementAtPoint(clientX: number, clientY: number): boolean {
  const target = document.elementFromPoint(clientX, clientY)
  return target !== null && target.closest(GRAPH_ELEMENT_SELECTOR) !== null
}
