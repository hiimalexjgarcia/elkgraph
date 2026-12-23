import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GraphToolbarOverflow } from './toolbar-overflow'

class FakeClassList {
  private readonly tokens = new Set<string>()
  add(...names: string[]): void {
    names.forEach((n) => this.tokens.add(n))
  }
  remove(...names: string[]): void {
    names.forEach((n) => this.tokens.delete(n))
  }
  contains(name: string): boolean {
    return this.tokens.has(name)
  }
}

class FakeTarget {
  private readonly listeners = new Map<string, Set<(event: unknown) => void>>()
  addEventListener(type: string, listener: (event: unknown) => void, options?: { signal?: AbortSignal }): void {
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

class FakeElement extends FakeTarget {
  tagName: string
  id = ''
  hidden = false
  disabled = false
  isConnected = true
  classList = new FakeClassList()
  dataset: Record<string, string | undefined> = {}
  style: Record<string, string> = {}
  attributes = new Map<string, string>()
  children: FakeElement[] = []
  parentElement: FakeElement | null = null
  width = 80
  clientWidth = 400
  focused = false

  constructor(tagName: string, id = '', opts: { width?: number; className?: string; dataset?: Record<string, string> } = {}) {
    super()
    this.tagName = tagName.toUpperCase()
    this.id = id
    this.width = opts.width ?? 80
    if (opts.className) {
      opts.className.split(/\s+/).filter(Boolean).forEach((c) => this.classList.add(c))
    }
    if (opts.dataset) {
      Object.assign(this.dataset, opts.dataset)
    }
  }

  get firstChild(): FakeElement | null {
    return this.children[0] ?? null
  }

  get nextElementSibling(): FakeElement | null {
    if (!this.parentElement) return null
    const idx = this.parentElement.children.indexOf(this)
    return idx >= 0 ? (this.parentElement.children[idx + 1] ?? null) : null
  }

  get previousElementSibling(): FakeElement | null {
    if (!this.parentElement) return null
    const idx = this.parentElement.children.indexOf(this)
    return idx > 0 ? (this.parentElement.children[idx - 1] ?? null) : null
  }

  get scrollWidth(): number {
    return this.children.filter((c) => !c.hidden).reduce((sum, c) => sum + c.width, 0)
  }

  appendChild(child: FakeElement): FakeElement {
    if (child.parentElement) {
      const idx = child.parentElement.children.indexOf(child)
      if (idx !== -1) child.parentElement.children.splice(idx, 1)
    }
    child.parentElement = this
    this.children.push(child)
    return child
  }

  insertBefore(child: FakeElement, ref: FakeElement | null): FakeElement {
    if (child.parentElement) {
      const idx = child.parentElement.children.indexOf(child)
      if (idx !== -1) child.parentElement.children.splice(idx, 1)
    }
    child.parentElement = this
    if (!ref) {
      this.children.push(child)
      return child
    }
    const refIdx = this.children.indexOf(ref)
    if (refIdx === -1) {
      this.children.push(child)
    } else {
      this.children.splice(refIdx, 0, child)
    }
    return child
  }

  contains(target: FakeElement): boolean {
    if (target === this) return true
    return this.children.some((c) => c.contains(target))
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value)
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null
  }

  focus(): void {
    this.focused = true
  }

  querySelector(selector: string): FakeElement | null {
    if (selector.includes('button')) {
      return this.children.find((c) => c.tagName === 'BUTTON' && !c.disabled) ?? null
    }
    return null
  }

  getBoundingClientRect(): { left: number; right: number; top: number; bottom: number; width: number; height: number } {
    return { left: 100, right: 320, top: 10, bottom: 54, width: 220, height: 44 }
  }
}

let mutationCallback: ((records: MutationRecord[]) => void) | undefined
const globals = globalThis as Record<string, unknown>
const savedGlobals = {
  window: globals.window,
  document: globals.document,
  Element: globals.Element,
  HTMLElement: globals.HTMLElement,
  Node: globals.Node,
  ResizeObserver: globals.ResizeObserver,
  MutationObserver: globals.MutationObserver,
}

let doc: FakeTarget
let win: FakeTarget & { innerWidth: number; innerHeight: number }

beforeEach(() => {
  mutationCallback = undefined
  doc = new FakeTarget()
  win = Object.assign(new FakeTarget(), { innerWidth: 617, innerHeight: 800 })
  globals.window = win
  globals.document = doc
  globals.Element = FakeElement
  globals.HTMLElement = FakeElement
  globals.Node = FakeElement
  globals.ResizeObserver = class {
    observe(): void {}
    disconnect(): void {}
  }
  globals.MutationObserver = class {
    constructor(cb: (records: MutationRecord[]) => void) {
      mutationCallback = cb
    }
    observe(): void {}
    disconnect(): void {}
  }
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

function buildFixture(clientWidth: number) {
  const toolbar = new FakeElement('div', 'toolbar')
  toolbar.clientWidth = clientWidth
  const addBtn = new FakeElement('button', 'add-node', { width: 50, dataset: { toolbarPriority: 'primary', graphRole: 'add-node' } })
  const connectBtn = new FakeElement('button', 'connect-mode', { width: 50, dataset: { toolbarPriority: 'primary', graphRole: 'connect-mode' } })
  const primaryDivider = new FakeElement('span', 'div-1', { width: 10, className: 'graph-toolbar__divider', dataset: { toolbarPriority: 'primary' } })
  const history = new FakeElement('div', 'graph-history', { width: 90, dataset: { toolbarPriority: 'primary', graphRole: 'history' } })
  const historyDivider = new FakeElement('span', 'div-2', { width: 10, className: 'graph-toolbar__divider graph-toolbar__divider--history' })
  const direction = new FakeElement('label', 'dir-label', { width: 90 })
  const algorithm = new FakeElement('label', 'alg-label', { width: 90 })
  const utilDivider = new FakeElement('span', 'div-3', { width: 10, className: 'graph-toolbar__divider' })
  const showGraph = new FakeElement('button', 'show-graph', { width: 50, dataset: { graphRole: 'show-graph' } })
  const shortcuts = new FakeElement('button', 'toggle-shortcuts', { width: 50, dataset: { graphRole: 'toggle-shortcuts' } })
  const toggleBtn = new FakeElement('button', 'overflow-toggle', { width: 44, className: 'graph-toolbar__overflow-toggle' })
  toggleBtn.hidden = true

  for (const el of [addBtn, connectBtn, primaryDivider, history, historyDivider, direction, algorithm, utilDivider, showGraph, shortcuts, toggleBtn]) {
    toolbar.appendChild(el)
  }

  const menu = new FakeElement('div', 'overflow-menu', { className: 'graph-toolbar__overflow-menu' })
  menu.hidden = true

  return { toolbar, toggleBtn, menu, showGraph, shortcuts, direction, algorithm, historyDivider, utilDivider }
}

describe('GraphToolbarOverflow', () => {
  it('hides the toggle and leaves all controls inline when there is enough space', () => {
    const { toolbar, toggleBtn, menu } = buildFixture(800)
    const controller = new GraphToolbarOverflow({
      toolbar: toolbar as unknown as HTMLElement,
      toggleButton: toggleBtn as unknown as HTMLButtonElement,
      menu: menu as unknown as HTMLElement,
    })

    controller.mount()

    expect(toggleBtn.hidden).toBe(true)
    expect(menu.children).toHaveLength(0)
    expect(toolbar.classList.contains('graph-toolbar--overflow')).toBe(true)
    controller.dispose()
  })

  it('overflows non-primary controls right-to-left while pinning primary controls and cleaning dividers', () => {
    // Primary (200) + toggle (44) + direction (90) = 334 <= 360; util + showGraph + shortcuts overflow
    const { toolbar, toggleBtn, menu, historyDivider, utilDivider } = buildFixture(360)
    const controller = new GraphToolbarOverflow({
      toolbar: toolbar as unknown as HTMLElement,
      toggleButton: toggleBtn as unknown as HTMLButtonElement,
      menu: menu as unknown as HTMLElement,
    })

    controller.mount()

    expect(toggleBtn.hidden).toBe(false)
    expect(toolbar.children.map((c) => c.id)).toEqual([
      'add-node',
      'connect-mode',
      'div-1',
      'graph-history',
      'div-2',
      'dir-label',
      'overflow-toggle',
    ])
    // Left-to-right order preserved inside the overflow menu
    expect(menu.children.map((c) => c.id)).toEqual([
      'alg-label',
      'div-3',
      'show-graph',
      'toggle-shortcuts',
    ])
    expect(historyDivider.hidden).toBe(false)
    expect(utilDivider.hidden).toBe(false)

    // Narrow further so direction also overflows, making historyDivider trailing in toolbar
    toolbar.clientWidth = 280
    controller.sync()
    expect(historyDivider.hidden).toBe(true)
    expect(historyDivider.dataset.overflowHidden).toBe('true')
    expect(menu.children.map((c) => c.id)).toEqual([
      'dir-label',
      'alg-label',
      'div-3',
      'show-graph',
      'toggle-shortcuts',
    ])
    controller.dispose()
  })

  it('places dynamically appended buttons after show-graph when show-graph is already overflowed', () => {
    const { toolbar, toggleBtn, menu } = buildFixture(320)
    const controller = new GraphToolbarOverflow({
      toolbar: toolbar as unknown as HTMLElement,
      toggleButton: toggleBtn as unknown as HTMLButtonElement,
      menu: menu as unknown as HTMLElement,
    })
    controller.mount()

    const markdownBtn = new FakeElement('button', 'show-markdown', { width: 50 })
    toolbar.appendChild(markdownBtn)
    mutationCallback?.([
      {
        addedNodes: [markdownBtn] as unknown as NodeList,
        removedNodes: [] as unknown as NodeList,
      } as unknown as MutationRecord,
    ])

    const idsInMenu = menu.children.map((c) => c.id)
    expect(idsInMenu.indexOf('show-markdown')).toBe(idsInMenu.indexOf('show-graph') + 1)
    expect(idsInMenu.indexOf('show-markdown')).toBeLessThan(idsInMenu.indexOf('toggle-shortcuts'))
    controller.dispose()
  })

  it('opens, updates aria-expanded, and closes on Escape restoring focus to toggle button', () => {
    const { toolbar, toggleBtn, menu } = buildFixture(320)
    const onOpenChange = vi.fn()
    const controller = new GraphToolbarOverflow({
      toolbar: toolbar as unknown as HTMLElement,
      toggleButton: toggleBtn as unknown as HTMLButtonElement,
      menu: menu as unknown as HTMLElement,
      onOpenChange,
    })
    controller.mount()

    controller.open()
    expect(controller.isOpen).toBe(true)
    expect(menu.hidden).toBe(false)
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true')
    expect(onOpenChange).toHaveBeenLastCalledWith(true)

    const preventDefault = vi.fn()
    const stopPropagation = vi.fn()
    doc.dispatch('keydown', { key: 'Escape', preventDefault, stopPropagation })

    expect(preventDefault).toHaveBeenCalledTimes(1)
    expect(stopPropagation).toHaveBeenCalledTimes(1)
    expect(controller.isOpen).toBe(false)
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false')
    expect(toggleBtn.focused).toBe(true)
    expect(onOpenChange).toHaveBeenLastCalledWith(false)
    controller.dispose()
  })
})
