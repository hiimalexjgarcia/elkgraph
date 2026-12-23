import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { isEditablePath, isInteractivePath, isViewportOverlayPath } from './interaction'

class FakeHTMLElement {
  isContentEditable = false
  dataset: Record<string, string | undefined> = {}
  classes = new Set<string>()
  classList = {
    contains: (name: string) => this.classes.has(name),
  }
}

class FakeInputElement extends FakeHTMLElement {
  constructor(public type: string) {
    super()
  }
}

class FakeTextAreaElement extends FakeHTMLElement {}
class FakeSelectElement extends FakeHTMLElement {}
class FakeButtonElement extends FakeHTMLElement {}
class FakeAnchorElement extends FakeHTMLElement {}

const domGlobals = globalThis as Record<string, unknown>
const savedGlobals = {
  HTMLElement: domGlobals.HTMLElement,
  HTMLInputElement: domGlobals.HTMLInputElement,
  HTMLTextAreaElement: domGlobals.HTMLTextAreaElement,
  HTMLSelectElement: domGlobals.HTMLSelectElement,
  HTMLButtonElement: domGlobals.HTMLButtonElement,
  HTMLAnchorElement: domGlobals.HTMLAnchorElement,
}

beforeEach(() => {
  domGlobals.HTMLElement = FakeHTMLElement
  domGlobals.HTMLInputElement = FakeInputElement
  domGlobals.HTMLTextAreaElement = FakeTextAreaElement
  domGlobals.HTMLSelectElement = FakeSelectElement
  domGlobals.HTMLButtonElement = FakeButtonElement
  domGlobals.HTMLAnchorElement = FakeAnchorElement
})

afterEach(() => {
  for (const [key, value] of Object.entries(savedGlobals)) {
    if (value === undefined) {
      delete domGlobals[key]
    } else {
      domGlobals[key] = value
    }
  }
})

describe('isEditablePath', () => {
  it('returns true for text inputs, textareas, and contenteditable elements', () => {
    const textInput = new FakeInputElement('text')
    const searchInput = new FakeInputElement('search')
    const textarea = new FakeTextAreaElement()
    const editable = new FakeHTMLElement()
    editable.isContentEditable = true

    expect(isEditablePath([textInput as unknown as EventTarget])).toBe(true)
    expect(isEditablePath([searchInput as unknown as EventTarget])).toBe(true)
    expect(isEditablePath([textarea as unknown as EventTarget])).toBe(true)
    expect(isEditablePath([editable as unknown as EventTarget])).toBe(true)
  })

  it('returns false for checkboxes, radios, and buttons', () => {
    const checkbox = new FakeInputElement('checkbox')
    const radio = new FakeInputElement('radio')
    const button = new FakeButtonElement()

    expect(isEditablePath([checkbox as unknown as EventTarget])).toBe(false)
    expect(isEditablePath([radio as unknown as EventTarget])).toBe(false)
    expect(isEditablePath([button as unknown as EventTarget])).toBe(false)
  })
})

describe('isInteractivePath', () => {
  it('returns true for checkboxes, text inputs, buttons, and graph-edit ignore targets', () => {
    const checkbox = new FakeInputElement('checkbox')
    const textInput = new FakeInputElement('text')
    const button = new FakeButtonElement()
    const ignored = new FakeHTMLElement()
    ignored.dataset.graphEdit = 'ignore'
    const plain = new FakeHTMLElement()

    expect(isInteractivePath([checkbox as unknown as EventTarget])).toBe(true)
    expect(isInteractivePath([textInput as unknown as EventTarget])).toBe(true)
    expect(isInteractivePath([button as unknown as EventTarget])).toBe(true)
    expect(isInteractivePath([ignored as unknown as EventTarget])).toBe(true)
    expect(isInteractivePath([plain as unknown as EventTarget])).toBe(false)
  })
})

describe('isViewportOverlayPath', () => {
  it('detects floating viewport overlays and handles elements lacking classList', () => {
    const zoomHud = new FakeHTMLElement()
    zoomHud.classes.add('graph-zoom-hud')
    const emptyState = new FakeHTMLElement()
    emptyState.classes.add('graph-empty-state')
    const details = new FakeHTMLElement()
    details.classes.add('graph-node-details')
    const shortcuts = new FakeHTMLElement()
    shortcuts.classes.add('graph-shortcuts')
    const plain = new FakeHTMLElement()
    const withoutClassList = Object.assign(new FakeHTMLElement(), { classList: undefined })

    expect(isViewportOverlayPath([zoomHud as unknown as EventTarget])).toBe(true)
    expect(isViewportOverlayPath([emptyState as unknown as EventTarget])).toBe(true)
    expect(isViewportOverlayPath([details as unknown as EventTarget])).toBe(true)
    expect(isViewportOverlayPath([shortcuts as unknown as EventTarget])).toBe(true)
    expect(isViewportOverlayPath([plain as unknown as EventTarget])).toBe(false)
    expect(isViewportOverlayPath([withoutClassList as unknown as EventTarget])).toBe(false)
  })
})
