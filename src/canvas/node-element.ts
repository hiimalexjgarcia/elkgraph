import { isInteractivePath } from '../dom/interaction'

const BaseHTMLElement: typeof HTMLElement =
  typeof HTMLElement !== 'undefined'
    ? HTMLElement
    : (class {} as unknown as typeof HTMLElement)

interface LabelChangeDetail {
  label: string
}

/** Max gap between two taps that counts as a double-tap. */
const doubleTapMaxIntervalMs = 320
/** Max distance the finger may drift between the two taps. */
const doubleTapMoveThresholdPx = 12

export class GraphNodeElement extends BaseHTMLElement {
  private editingInput?: HTMLInputElement
  private lastTapTime = 0
  private lastTapX = 0
  private lastTapY = 0

  constructor() {
    super()

    const shadow = this.attachShadow({ mode: 'open' })
    shadow.innerHTML = `
      <style>
        :host {
          display: block;
          position: absolute;
        }

        .node {
          position: relative;
          display: flex;
          align-items: center;
          box-sizing: border-box;
          width: 100%;
          height: 100%;
          border: 1px solid black;
          background-color: rgb(240, 240, 240);
          box-shadow: rgba(0, 0, 0, .25) 3px 3px 3px;
        }

        @media (prefers-contrast: more) {
          .node {
            border-width: 2px;
          }
        }

        input {
          box-sizing: border-box;
          flex: 1 1 auto;
          width: 100%;
          height: 100%;
          padding: 0 6px;
          font: inherit;
          font-size: 0.8rem;
          color: #212529;
          background-color: #fff;
          border: 1px solid #0d6efd;
          outline: none;
        }

        @media (prefers-color-scheme: dark) {
          .node {
            border-color: #6c757d;
            background-color: #343a40;
            color: #f8f9fa;
            box-shadow: rgba(0, 0, 0, .5) 3px 3px 3px;
          }

          input {
            color: #f8f9fa;
            background-color: #16191d;
            border-color: #0dcaf0;
          }
        }

        ::slotted([slot="start"]) {
          flex: 0 0 auto;
        }

        ::slotted(.graph-node-label) {
          box-sizing: border-box;
          flex: 1 1 0%;
          min-width: 0;
          height: 100%;
          overflow: hidden;
          overflow-wrap: anywhere;
        }
      </style>
      <div class="node" part="node"><slot name="start"></slot><slot></slot></div>
    `

    this.addEventListener('dblclick', (event) => {
      if (!isInteractivePath(event.composedPath())) {
        this.startEditing()
      }
    })
    // Touch devices do not fire dblclick, so detect a double-tap manually.
    this.addEventListener('pointerup', (event) => {
      if (event.pointerType !== 'touch' || this.editingInput || isInteractivePath(event.composedPath())) {
        return
      }
      const now = performance.now()
      const moved = Math.hypot(event.clientX - this.lastTapX, event.clientY - this.lastTapY)
      if (now - this.lastTapTime < doubleTapMaxIntervalMs && moved < doubleTapMoveThresholdPx) {
        this.lastTapTime = 0
        this.startEditing()
        return
      }
      this.lastTapTime = now
      this.lastTapX = event.clientX
      this.lastTapY = event.clientY
    })
  }

  connectedCallback(): void {
    // The connection handle lives in the light DOM (so it survives label
    // edits, which only swap the rendered slot) and is positioned over the
    // node centre by the page stylesheet. It must be added here (not in the
    // constructor) because custom element constructors may not insert children.
    if (!this.querySelector(':scope > .graph-endpoint')) {
      const endpoint = document.createElement('span')
      endpoint.className = 'graph-endpoint'
      endpoint.setAttribute('aria-hidden', 'true')
      this.appendChild(endpoint)
    }
  }

  editLabel(): void {
    this.startEditing()
  }

  /** Current label text, independent of the connection handle child. */
  getLabel(): string {
    return this.labelElement?.textContent ?? ''
  }

  /** Set the label text, creating the label span if needed. */
  setLabel(label: string): void {
    let span = this.labelElement
    if (!span) {
      span = document.createElement('span')
      span.className = 'graph-node-label'
      this.prepend(span)
    }
    span.textContent = label
    if (span.getAttribute('title') !== label) {
      span.setAttribute('title', label)
    }
  }

  /** Sync the truncated-label marker class with the rendered label overflow. */
  syncLabelTruncation(): boolean {
    const span = this.labelElement
    const truncated = Boolean(span && span.clientHeight > 0 && span.scrollHeight > span.clientHeight + 1)
    this.classList.toggle('graph-node-label-truncated', truncated)
    return truncated
  }

  private get labelElement(): HTMLSpanElement | null {
    return this.querySelector<HTMLSpanElement>(':scope > .graph-node-label')
  }

  private startEditing(): void {
    if (this.editingInput) {
      return
    }

    const nodeContent = this.shadowRoot?.querySelector('.node')
    if (!nodeContent) {
      return
    }

    const originalLabel = this.getLabel()
    const itemName = this.dataset.itemLabel?.trim() || 'node'
    const input = document.createElement('input')
    input.type = 'text'
    input.value = originalLabel
    input.setAttribute(
      'aria-label',
      originalLabel ? `Edit ${itemName} "${originalLabel}"` : `Edit ${itemName} label`,
    )
    this.editingInput = input
    this.dispatchEvent(new Event('label-edit-start', { bubbles: true, composed: true }))
    nodeContent.replaceChildren(input)
    input.focus()
    input.select()

    const finishEditing = (save: boolean): void => {
      if (this.editingInput !== input) {
        return
      }

      this.editingInput = undefined
      const label = save ? input.value : originalLabel
      this.setLabel(label)
      const startSlot = document.createElement('slot')
      startSlot.name = 'start'
      nodeContent.replaceChildren(startSlot, document.createElement('slot'))
      this.syncLabelTruncation()
      this.dispatchEvent(new Event('label-edit-end', { bubbles: true, composed: true }))

      if (save && label !== originalLabel) {
        this.dispatchEvent(new CustomEvent<LabelChangeDetail>('label-change', {
          bubbles: true,
          composed: true,
          detail: { label },
        }))
      }
    }

    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        finishEditing(true)
      } else if (event.key === 'Escape') {
        finishEditing(false)
      }
    })
    input.addEventListener('blur', () => finishEditing(true))
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'graph-node': GraphNodeElement
  }

  interface HTMLElementEventMap {
    'label-change': CustomEvent<LabelChangeDetail>
    'label-edit-start': Event
    'label-edit-end': Event
  }
}

export function registerGraphNodeElement(): void {
  if (typeof customElements !== 'undefined' && !customElements.get('graph-node')) {
    customElements.define('graph-node', GraphNodeElement)
  }
}

registerGraphNodeElement()
