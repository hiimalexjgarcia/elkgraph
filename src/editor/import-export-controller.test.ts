import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Graph } from '../graph/graph'
import { GraphHistory } from '../graph/graph-history'
import { exportGraphJson } from '../graph/graph-serialization'
import type { GraphCanvas } from '../canvas/graph-canvas'
import { EditorModal, GraphImportExportController } from './import-export-controller'

class FakeClassList {
  private readonly set = new Set<string>()

  constructor(initial: string[] = []) {
    for (const name of initial) {
      this.set.add(name)
    }
  }

  add(...tokens: string[]): void {
    for (const token of tokens) {
      this.set.add(token)
    }
  }

  remove(...tokens: string[]): void {
    for (const token of tokens) {
      this.set.delete(token)
    }
  }

  contains(token: string): boolean {
    return this.set.has(token)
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
  className = ''
  classList = new FakeClassList()
  style: Record<string, string> = {}
  attributes = new Map<string, string>()
  children: FakeElement[] = []
  isConnected = true
  focused = false
  removed = false

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value)
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name)
  }

  appendChild(child: FakeElement): FakeElement {
    this.children.push(child)
    return child
  }

  remove(): void {
    this.removed = true
  }

  focus(): void {
    this.focused = true
  }

  closest(_selector: string): FakeElement | null {
    return null
  }
}

const globals = globalThis as Record<string, unknown>
const savedGlobals = {
  document: globals.document,
  Element: globals.Element,
  HTMLElement: globals.HTMLElement,
}

beforeEach(() => {
  globals.Element = FakeElement
  globals.HTMLElement = FakeElement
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

describe('EditorModal', () => {
  it('shows, traps backdrop/escape closes, and restores focus on hide', () => {
    const trigger = new FakeElement()
    const body = new FakeElement()
    const doc = new FakeTarget() as FakeTarget & {
      activeElement: FakeElement | null
      body: FakeElement
      createElement: () => FakeElement
    }
    doc.activeElement = trigger
    doc.body = body
    doc.createElement = () => new FakeElement()
    globals.document = doc

    const modalEl = new FakeElement()
    const modal = new EditorModal(modalEl as unknown as HTMLElement)

    expect(modal.isOpen).toBe(false)
    modal.show()

    expect(modal.isOpen).toBe(true)
    expect(modalEl.style.display).toBe('block')
    expect(modalEl.getAttribute('aria-modal')).toBe('true')
    expect(modalEl.getAttribute('aria-hidden')).toBeNull()
    expect(modalEl.focused).toBe(true)
    expect(body.children).toHaveLength(1)
    expect(body.children[0].className).toBe('modal-backdrop fade show')

    const preventDefault = vi.fn()
    doc.dispatch('keydown', { key: 'Escape', preventDefault })

    expect(preventDefault).toHaveBeenCalledTimes(1)
    expect(modal.isOpen).toBe(false)
    expect(modalEl.style.display).toBe('none')
    expect(modalEl.getAttribute('aria-hidden')).toBe('true')
    expect(body.children[0].removed).toBe(true)
    expect(trigger.focused).toBe(true)

    // Backdrop click also closes the modal
    modal.show()
    expect(modal.isOpen).toBe(true)
    modalEl.dispatch('click', { target: modalEl })
    expect(modal.isOpen).toBe(false)

    // Dispose cleans up when open
    modal.show()
    modal.dispose()
    expect(modal.isOpen).toBe(false)
  })
})

describe('GraphImportExportController', () => {
  it('exports JSON, imports valid JSON as an undoable history entry, and rejects invalid/oversized files', async () => {
    const graph = new Graph([{ id: 'a', label: 'A' }], [])
    const history = new GraphHistory(graph)
    const render = vi.fn(async () => {})
    const fitToScreen = vi.fn()
    const canvas = { render, fitToScreen } as unknown as GraphCanvas
    const viewport = { classList: new FakeClassList() } as unknown as HTMLDivElement
    const onBeforeImport = vi.fn()
    const onStatus = vi.fn()

    const controller = new GraphImportExportController({
      graph,
      canvas,
      history,
      elements: {
        viewport,
        exportGraphButton: null,
        importGraphButton: null,
        showGraphButton: null,
        emptyImportButton: null,
        importGraphInput: null,
        graphDump: null,
        graphModalElement: null,
        copyGraphJsonButton: null,
        downloadGraphJsonButton: null,
        importGraphFileButton: null,
        importGraphJsonButton: null,
        graphImportError: null,
      },
      onBeforeImport,
      onStatus,
      isDisposed: () => false,
    })

    expect(JSON.parse(controller.exportJson())).toEqual(JSON.parse(exportGraphJson(graph)))

    const invalidResult = await controller.importGraphJson('{bad-json')
    expect(invalidResult.ok).toBe(false)
    expect(onBeforeImport).not.toHaveBeenCalled()

    const oversized = { size: 6 * 1024 * 1024 } as File
    const sizeResult = await controller.importGraphFile(oversized)
    expect(sizeResult).toEqual({ ok: false, error: 'File is too large to import (max 5 MB).' })

    const incoming = JSON.stringify({
      version: 1,
      nodes: [
        { id: 'x', label: 'X' },
        { id: 'y', label: 'Y' },
      ],
      edges: [{ id: 'xy', sourceNodeId: 'x', targetNodeId: 'y' }],
    })
    const validResult = await controller.importGraphJson(incoming)
    expect(validResult.ok).toBe(true)
    expect(onBeforeImport).toHaveBeenCalledTimes(1)
    expect(graph.nodes.map((n) => n.id)).toEqual(['x', 'y'])
    expect(history.undoLabel).toBe('Import graph')
    expect(fitToScreen).toHaveBeenCalledTimes(1)
    expect(onStatus).toHaveBeenLastCalledWith('Imported 2 nodes and 1 edge.', { transient: true })

    history.undo()
    expect(graph.nodes.map((n) => n.id)).toEqual(['a'])
  })
})
