import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { InputModalityTracker } from './input-modality'

class FakeTarget {
  private readonly listeners = new Map<string, Set<(event: unknown) => void>>()

  addEventListener(
    type: string,
    listener: (event: unknown) => void,
    options?: { signal?: AbortSignal },
  ): void {
    let set = this.listeners.get(type)
    if (!set) {
      set = new Set()
      this.listeners.set(type, set)
    }
    set.add(listener)
    options?.signal?.addEventListener('abort', () => {
      set?.delete(listener)
    }, { once: true })
  }

  dispatch(type: string, event: unknown): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) {
      listener(event)
    }
  }
}

class FakeInputElement {
  isContentEditable = false
  constructor(public type = 'text') {}
}

class FakeMediaQueryList extends FakeTarget {
  constructor(
    public media: string,
    public matches: boolean,
  ) {
    super()
  }
}

const globals = globalThis as Record<string, unknown>
const savedGlobals = {
  window: globals.window,
  document: globals.document,
  HTMLElement: globals.HTMLElement,
  HTMLInputElement: globals.HTMLInputElement,
}

let mediaMap: Map<string, FakeMediaQueryList>
let doc: FakeTarget
let root: { dataset: Record<string, string> }

function setMedia(matches: Record<string, boolean>): void {
  for (const [query, value] of Object.entries(matches)) {
    const existing = mediaMap.get(query)
    if (existing) {
      existing.matches = value
    } else {
      mediaMap.set(query, new FakeMediaQueryList(query, value))
    }
  }
}

beforeEach(() => {
  mediaMap = new Map()
  setMedia({
    '(pointer: coarse)': true,
    '(hover: none)': true,
    '(hover: hover)': false,
    '(any-pointer: fine)': false,
  })
  doc = new FakeTarget()
  root = { dataset: {} }
  globals.window = {
    matchMedia: (query: string) => {
      const existing = mediaMap.get(query)
      if (existing) {
        return existing
      }
      const created = new FakeMediaQueryList(query, false)
      mediaMap.set(query, created)
      return created
    },
  }
  globals.document = doc
  globals.HTMLElement = class {}
  globals.HTMLInputElement = FakeInputElement
})

afterEach(() => {
  for (const [key, value] of Object.entries(savedGlobals)) {
    if (value === undefined) {
      delete globals[key]
    } else {
      globals[key] = value
    }
  }
})

describe('InputModalityTracker', () => {
  it('seeds touch mode from coarse/no-hover media queries and reflects dataset attributes', () => {
    const tracker = new InputModalityTracker(root as unknown as HTMLElement)
    tracker.mount()

    expect(tracker.mode).toBe('touch')
    expect(tracker.isTouch).toBe(true)
    expect(tracker.hasKeyboard).toBe(false)
    expect(root.dataset).toEqual({
      inputMode: 'touch',
      hasKeyboard: 'false',
    })

    tracker.dispose()
  })

  it('switches mode live on pointerdown for mouse, pen, and touch and notifies subscribers', () => {
    const tracker = new InputModalityTracker(root as unknown as HTMLElement)
    const listener = vi.fn()
    tracker.subscribe(listener)
    tracker.mount()

    doc.dispatch('pointerdown', { pointerType: 'mouse' })
    expect(tracker.mode).toBe('pointer')
    expect(root.dataset.inputMode).toBe('pointer')
    expect(listener).toHaveBeenLastCalledWith({ mode: 'pointer', hasKeyboard: false })

    doc.dispatch('pointerdown', { pointerType: 'touch' })
    expect(tracker.mode).toBe('touch')
    expect(root.dataset.inputMode).toBe('touch')

    doc.dispatch('pointerdown', { pointerType: 'pen' })
    expect(tracker.mode).toBe('pointer')
    expect(root.dataset.inputMode).toBe('pointer')

    tracker.dispose()
  })

  it('ignores editable keydown events and sets hasKeyboard on non-editable keydown', () => {
    const tracker = new InputModalityTracker(root as unknown as HTMLElement)
    tracker.mount()

    const textInput = new FakeInputElement('text')
    doc.dispatch('keydown', { composedPath: () => [textInput] })
    expect(tracker.hasKeyboard).toBe(false)
    expect(root.dataset.hasKeyboard).toBe('false')

    doc.dispatch('keydown', { composedPath: () => [] })
    expect(tracker.hasKeyboard).toBe(true)
    expect(root.dataset.hasKeyboard).toBe('true')

    tracker.dispose()
  })

  it('resyncs on media-query changes and stops reacting after dispose', () => {
    const tracker = new InputModalityTracker(root as unknown as HTMLElement)
    tracker.mount()

    setMedia({
      '(pointer: coarse)': false,
      '(hover: none)': false,
      '(hover: hover)': true,
      '(any-pointer: fine)': true,
    })
    mediaMap.get('(hover: hover)')?.dispatch('change', {})
    expect(tracker.current).toEqual({ mode: 'pointer', hasKeyboard: true })

    tracker.dispose()
    doc.dispatch('pointerdown', { pointerType: 'touch' })
    expect(tracker.mode).toBe('pointer')
  })
})
