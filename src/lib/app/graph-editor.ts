import Modal from 'bootstrap/js/dist/modal'
import { GraphContextMenu } from '../ui/graph-context-menu'
import {
  renderGraphEditorShell,
  type GraphEditorTemplateOptions,
} from '../ui/graph-editor-template'
import type { NodeDetailsContent } from '../ui/graph-node-details-popover'
import { GraphSelectionBar, type SelectionBarAction } from '../ui/graph-selection-bar'
import { nodePositionFromCenter, unclampedNodePositionFromCenter } from '../graph/node-geometry'
import type { Graph, GraphNode, GraphPosition } from '../graph/graph'
import { exportGraphJson, parseGraphJson, type GraphImportResult } from '../graph/graph-serialization'
import type { LayoutAlgorithm, LayoutDirection } from '../layout/elk-layout'
import { GraphCanvas, type NodeDecorator } from './graph-canvas'
import { GraphClipboard, type ClipboardFragmentKind } from './graph-clipboard'
import { GraphHistory, type GraphSnapshot } from './graph-history'
import { GraphMarqueeSelectionController } from './graph-marquee-selection-controller'
import { GraphSelectionController } from './graph-selection-controller'
import { saveStoredGraph, type StorageLike } from './graph-storage'
import {
  readStoredLayoutAlgorithm,
  readStoredLayoutDirection,
  writeStoredLayoutAlgorithm,
  writeStoredLayoutDirection,
} from './layout-preferences'
import { LongPressDetector } from './long-press-detector'
import { edgeFromPath, isEditablePath, isInteractivePath, nodeFromPath, nodeFromPathOrPoint } from './graph-dom'

/** How long the transient "Zoom N%" status stays before it is cleared. */
const zoomStatusDurationMs = 1500
const actionStatusDurationMs = 2200
const maxImportFileSizeBytes = 5 * 1024 * 1024

const layoutDirectionIcons: Record<LayoutDirection, string> = {
  DOWN: 'bi-arrow-down',
  RIGHT: 'bi-arrow-right',
  UP: 'bi-arrow-up',
  LEFT: 'bi-arrow-left',
}

const layoutAlgorithmIcons: Record<LayoutAlgorithm, string> = {
  layered: 'bi-layers',
  stress: 'bi-bounding-box-circles',
  force: 'bi-magnet',
  radial: 'bi-bullseye',
  mrtree: 'bi-tree',
  box: 'bi-grid-3x3-gap',
}

export type { ClipboardFragmentKind }

export type PastedNodeTransform<TNode extends GraphNode = GraphNode> = (
  node: TNode,
  kind: ClipboardFragmentKind,
) => void

type GraphEditorAction =
  | { type: 'edit-node'; nodeId: string }
  | { type: 'delete-node'; nodeId: string }
  | { type: 'delete-selection' }
  | { type: 'delete-edge'; edgeId: string }
  | { type: 'insert-node'; edgeId: string }
  | { type: 'paste-on-edge'; edgeId: string }
  | { type: 'paste-after-node'; nodeId: string }
  | { type: 'add-node'; position: GraphPosition }
  | { type: 'connect-node'; nodeId: string }
  | { type: 'copy-node' }
  | { type: 'cut-node' }
  | { type: 'duplicate-node' }
  | { type: 'paste'; position?: GraphPosition }

export interface GraphEditorOptions<TNode extends GraphNode = GraphNode> {
  /** Called after any undoable graph change, including undo and redo. */
  onGraphChange?: () => void
  /** Default filename used when downloading an exported graph JSON file. */
  exportFilename?: string
  /** When set, automatically persists the serialized graph to storage on changes and unload. */
  storageKey?: string
  /** Custom storage backend used with `storageKey` (defaults to `localStorage`). */
  storage?: StorageLike
  /** Options passed to `renderGraphEditorShell()` when `root` does not already contain editor markup. */
  template?: GraphEditorTemplateOptions
  /** Optional hook called on each `<graph-node>` after scene sync and label edits. */
  decorateNode?: NodeDecorator<TNode>
  /** Custom accessible label builder for `<graph-node>` elements. */
  getNodeAriaLabel?: (node: TNode, graph: Graph<TNode>) => string
  /** Custom ARIA role applied to `<graph-node>` elements (defaults to `"button"`). */
  nodeRole?: string
  /** Optional provider for touch details popover metadata on truncated labels. */
  getNodeDetails?: (node: TNode, graph: Graph<TNode>) => NodeDetailsContent
  /** Set to `false` to disable the built-in touch details popover for clipped labels. */
  enableNodeDetailsPopover?: boolean
  /** Optional hook run on each newly created node during paste/duplicate. */
  transformPastedNode?: PastedNodeTransform<TNode>
}

function queryEditorElement<T extends Element>(
  root: ParentNode,
  role: string,
  legacyId: string,
): T | null {
  return root.querySelector<T>(`[data-graph-role="${role}"], #${legacyId}`)
}

function requireEditorElement<T extends Element>(
  root: ParentNode,
  role: string,
  legacyId: string,
): T {
  const element = queryEditorElement<T>(root, role, legacyId)
  if (!element) {
    throw new Error(`Required graph editor element not found: [data-graph-role="${role}"] or #${legacyId}`)
  }
  return element
}

function restoreSelectValue(select: HTMLSelectElement, value: string | undefined): void {
  if (value && Array.from(select.options).some((option) => option.value === value)) {
    select.value = value
  }
}

export class GraphEditor<TNode extends GraphNode = GraphNode> {
  private readonly root: HTMLElement
  private readonly container: HTMLDivElement
  private readonly viewport: HTMLDivElement
  private readonly addNodeButton: HTMLButtonElement
  private readonly exportGraphButton: HTMLButtonElement | null
  private readonly importGraphButton: HTMLButtonElement | null
  private readonly showGraphButton: HTMLButtonElement | null
  private readonly toggleShortcutsButton: HTMLButtonElement | null
  private readonly closeShortcutsButton: HTMLButtonElement | null
  private readonly shortcutsPanel: HTMLElement | null
  private readonly layoutDirectionSelect: HTMLSelectElement
  private readonly layoutAlgorithmSelect: HTMLSelectElement
  private readonly layoutDirectionIcon: HTMLElement | null
  private readonly layoutAlgorithmIcon: HTMLElement | null
  private readonly connectModeButton: HTMLButtonElement
  private readonly editSelectedButton: HTMLButtonElement
  private readonly deleteSelectedButton: HTMLButtonElement
  private readonly insertSelectedButton: HTMLButtonElement
  private readonly zoomInButton: HTMLButtonElement
  private readonly zoomOutButton: HTMLButtonElement
  private readonly fitGraphButton: HTMLButtonElement
  private readonly actionStatus: HTMLSpanElement
  private readonly clipboardStatus: HTMLElement | null
  private readonly clipboardLabel: HTMLElement | null
  private readonly clearClipboardButton: HTMLButtonElement | null
  private readonly selectionStatus: HTMLSpanElement | null
  private readonly undoButton: HTMLButtonElement | null
  private readonly redoButton: HTMLButtonElement | null
  private readonly emptyAddButton: HTMLButtonElement | null
  private readonly emptyImportButton: HTMLButtonElement | null
  private readonly importGraphInput: HTMLInputElement | null
  private readonly graphDump: HTMLElement | null
  private readonly graphModalElement: HTMLElement | null
  private readonly graphModal: Modal | null
  private readonly copyGraphJsonButton: HTMLButtonElement | null
  private readonly downloadGraphJsonButton: HTMLButtonElement | null
  private readonly importGraphFileButton: HTMLButtonElement | null
  private readonly importGraphJsonButton: HTMLButtonElement | null
  private readonly graphImportError: HTMLElement | null
  private readonly contextMenu: GraphContextMenu<GraphEditorAction>
  private readonly selectionBar?: GraphSelectionBar
  private readonly canvas: GraphCanvas<TNode>
  private readonly marquee: GraphMarqueeSelectionController
  private readonly selection: GraphSelectionController
  private readonly history: GraphHistory<TNode>
  private readonly clipboard: GraphClipboard
  private readonly onGraphChange: () => void
  private readonly exportFilename: string
  private readonly storageKey?: string
  private readonly storage?: StorageLike
  private readonly itemLabel: string
  private readonly itemsLabel: string
  private readonly modKey: string
  private readonly renderedShell: boolean
  private mounted = false
  private pendingAddNode = false
  private editingLabel = false
  private listenerController?: AbortController
  private unsubscribeHistory?: () => void
  private unsubscribeClipboard?: () => void
  private disposed = false
  private statusTimer?: number
  private pendingLabelSnapshot?: GraphSnapshot
  private pasteHandledByEvent = false
  private pasteFallbackTimer?: number
  private fileDragDepth = 0
  /** Touch-first devices get tap/long-press wording instead of mouse/keyboard hints. */
  private readonly coarsePointer = window.matchMedia('(hover: none), (pointer: coarse)').matches
  private readonly longPress = new LongPressDetector({
    onLongPress: (path, x, y) => this.showContextMenuAt(path, x, y),
    onTap: (event) => this.handleCanvasClick(event),
  })

  constructor(
    root: HTMLElement,
    private readonly graph: Graph<TNode>,
    options: GraphEditorOptions<TNode> = {},
  ) {
    this.root = root
    this.onGraphChange = options.onGraphChange ?? (() => {})
    this.exportFilename = options.exportFilename ?? 'graph.json'
    this.storageKey = options.storageKey
    this.storage = options.storage
    this.itemLabel = options.template?.labels?.item?.trim() || 'node'
    this.itemsLabel = options.template?.labels?.items?.trim() || `${this.itemLabel}s`
    this.modKey = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent)
      ? '⌘'
      : 'Ctrl+'
    if (!queryEditorElement(root, 'canvas', 'graph-canvas')) {
      renderGraphEditorShell(root, options.template)
      this.renderedShell = true
    } else {
      root.classList.add('graph-editor')
      this.renderedShell = false
    }

    this.history = new GraphHistory(graph)
    this.clipboard = new GraphClipboard()
    this.container = requireEditorElement(root, 'canvas', 'graph-canvas')
    this.viewport = requireEditorElement(root, 'viewport', 'graph-viewport')
    this.addNodeButton = requireEditorElement(root, 'add-node', 'add-node')
    this.exportGraphButton = queryEditorElement(root, 'export-graph', 'export-graph')
    this.importGraphButton = queryEditorElement(root, 'import-graph', 'import-graph')
    this.showGraphButton = queryEditorElement(root, 'show-graph', 'show-graph')
    this.toggleShortcutsButton = queryEditorElement(root, 'toggle-shortcuts', 'toggle-shortcuts')
    this.closeShortcutsButton = queryEditorElement(root, 'close-shortcuts', 'close-shortcuts')
    this.shortcutsPanel = queryEditorElement(root, 'shortcuts', 'graph-shortcuts')
    this.layoutDirectionSelect = requireEditorElement(root, 'layout-direction', 'layout-direction')
    this.layoutAlgorithmSelect = requireEditorElement(root, 'layout-algorithm', 'layout-algorithm')
    restoreSelectValue(this.layoutDirectionSelect, readStoredLayoutDirection())
    restoreSelectValue(this.layoutAlgorithmSelect, readStoredLayoutAlgorithm())
    this.layoutDirectionIcon = queryEditorElement(root, 'layout-direction-icon', 'layout-direction-icon')
    this.layoutAlgorithmIcon = queryEditorElement(root, 'layout-algorithm-icon', 'layout-algorithm-icon')
    this.connectModeButton = requireEditorElement(root, 'connect-mode', 'connect-mode')
    this.editSelectedButton = requireEditorElement(root, 'edit-selected', 'edit-selected')
    this.deleteSelectedButton = requireEditorElement(root, 'delete-selected', 'delete-selected')
    this.insertSelectedButton = requireEditorElement(root, 'insert-selected', 'insert-node-selected')
    this.zoomInButton = requireEditorElement(root, 'zoom-in', 'zoom-in')
    this.zoomOutButton = requireEditorElement(root, 'zoom-out', 'zoom-out')
    this.fitGraphButton = requireEditorElement(root, 'fit-graph', 'fit-graph')
    this.actionStatus = requireEditorElement(root, 'action-status', 'graph-action-status')
    this.clipboardStatus = queryEditorElement(root, 'clipboard-status', 'graph-clipboard-status')
    this.clipboardLabel = this.clipboardStatus?.querySelector<HTMLElement>('[data-graph-role="clipboard-label"]') ?? null
    this.clearClipboardButton = queryEditorElement(root, 'clear-clipboard', 'clear-clipboard')
    this.selectionStatus = queryEditorElement(root, 'selection-status', 'graph-selection-status')
    this.undoButton = queryEditorElement(root, 'undo', 'undo-last')
    this.redoButton = queryEditorElement(root, 'redo', 'redo-last')
    this.emptyAddButton = queryEditorElement(root, 'empty-add-node', 'empty-add-node')
    this.emptyImportButton = queryEditorElement(root, 'empty-import-graph', 'empty-import-graph')
    this.importGraphInput = queryEditorElement(root, 'import-input', 'import-graph-input')
    this.graphDump = queryEditorElement(root, 'graph-dump', 'graph-dump')
    this.graphModalElement = queryEditorElement(root, 'modal', 'graph-modal')
    this.graphModal = this.graphModalElement ? Modal.getOrCreateInstance(this.graphModalElement) : null
    this.copyGraphJsonButton = queryEditorElement(root, 'copy-json', 'copy-graph-json')
    this.downloadGraphJsonButton = queryEditorElement(root, 'download-json', 'download-graph-json')
    this.importGraphFileButton = queryEditorElement(root, 'import-file', 'import-graph-file')
    this.importGraphJsonButton = queryEditorElement(root, 'import-json', 'import-graph-json')
    this.graphImportError = queryEditorElement(root, 'import-error', 'graph-import-error')
    this.canvas = new GraphCanvas<TNode>(
      this.container,
      graph,
      this.viewport,
      requireEditorElement(root, 'surface', 'graph-surface'),
      (message) => this.setStatus(message),
      (nodeId) => this.selection.selectNode(nodeId),
      {
        layoutDirection: this.layoutDirectionSelect.value as LayoutDirection,
        layoutAlgorithm: this.layoutAlgorithmSelect.value as LayoutAlgorithm,
        history: this.history,
        decorateNode: options.decorateNode,
        getNodeAriaLabel: options.getNodeAriaLabel,
        nodeRole: options.nodeRole,
        getNodeDetails: options.getNodeDetails,
        enableNodeDetailsPopover: options.enableNodeDetailsPopover,
      },
    )
    this.selection = new GraphSelectionController({
      container: this.container,
      graph,
      canvas: this.canvas,
      history: this.history,
      clipboard: this.clipboard,
      itemLabel: this.itemLabel,
      itemsLabel: this.itemsLabel,
      transformPastedNode: options.transformPastedNode as
        ((node: GraphNode, kind: ClipboardFragmentKind) => void) | undefined,
      buttons: {
        connect: this.connectModeButton,
        edit: this.editSelectedButton,
        delete: this.deleteSelectedButton,
        insert: this.insertSelectedButton,
      },
      onSelectionChange: () => this.syncSelectionBar(),
      onSelectionStatus: (message) => this.setSelectionStatus(message),
      onStatus: (message, statusOptions) => this.setStatus(message, statusOptions),
    })
    this.marquee = new GraphMarqueeSelectionController({
      viewport: this.viewport,
      container: this.container,
      getSelectedNodeIds: () => this.selection.selectedNodeIds,
      onSelectNodes: (ids) => this.selection.selectNodes(ids, { focus: false }),
      suppressClick: () => this.canvas.suppressClickOnce(),
    })
    this.contextMenu = new GraphContextMenu<GraphEditorAction>((action) => this.handleContextAction(action))
    const selectionBarElement = queryEditorElement<HTMLElement>(root, 'selection-bar', 'graph-selection-bar')
    if (selectionBarElement) {
      this.selectionBar = new GraphSelectionBar(selectionBarElement, (action) => this.handleSelectionBarAction(action))
      this.root.classList.add('graph-editor--has-selection-bar')
    }
    this.unsubscribeHistory = this.history.subscribe(() => {
      this.syncHistoryButtons()
      this.syncSelectionBar()
      if (this.storageKey) {
        saveStoredGraph(this.storageKey, this.graph, this.storage)
      }
      this.onGraphChange()
    })
    this.unsubscribeClipboard = this.clipboard.subscribe(() => {
      this.syncClipboardStatus()
      this.syncSelectionBar()
    })
  }

  mount(): void {
    if (this.disposed) {
      throw new Error('Cannot mount a disposed graph editor')
    }
    if (this.mounted) {
      return
    }
    this.mounted = true
    const listeners = new AbortController()
    this.listenerController = listeners
    // Bind to the viewport (not the canvas) so taps on empty space — which
    // land on the surface/viewport, outside #graph-canvas — still reach the
    // click/long-press handlers (e.g. Connect-mode "tap empty area").
    this.viewport.addEventListener('contextmenu', (event) => this.showContextMenu(event), { signal: listeners.signal })
    this.viewport.addEventListener('click', (event) => this.handleCanvasClick(event), { signal: listeners.signal })
    this.viewport.addEventListener('dblclick', (event) => {
      const edge = edgeFromPath(event.composedPath())
      if (edge?.dataset.edgeId) {
        this.selection.selectEdge(edge.dataset.edgeId)
        this.selection.insertSelectedEdge()
        this.focusAddNode()
      }
    }, { signal: listeners.signal })
    this.viewport.addEventListener('pointerdown', this.longPress.pointerDown, { capture: true, signal: listeners.signal })
    // The viewport captures the pointer during pan/pinch, so listen for
    // move/up/cancel at the document level to still cancel the long-press.
    document.addEventListener('pointermove', this.longPress.pointerMove, { capture: true, signal: listeners.signal })
    document.addEventListener('pointerup', this.longPress.pointerUp, { capture: true, signal: listeners.signal })
    document.addEventListener('pointercancel', this.longPress.pointerCancel, { capture: true, signal: listeners.signal })
    this.viewport.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') {
        return
      }

      const path = event.composedPath()
      if (isInteractivePath(path)) {
        return
      }

      const node = nodeFromPath(path)
      if (node) {
        event.preventDefault()
        this.showNodeContextMenu(node, 0, 0)
        return
      }

      const edge = edgeFromPath(path)
      if (edge) {
        event.preventDefault()
        this.showEdgeContextMenu(edge, 0, 0)
      }
    }, { signal: listeners.signal })

    this.addNodeButton.addEventListener('click', () => this.toggleAddNodePlacement(), { signal: listeners.signal })
    this.exportGraphButton?.addEventListener('click', () => this.downloadGraph(), { signal: listeners.signal })
    this.importGraphButton?.addEventListener('click', () => this.triggerFileImport(), { signal: listeners.signal })
    this.emptyAddButton?.addEventListener('click', () => {
      // The empty state is only shown with no nodes, and layout positions the
      // new node, so a nominal position is enough.
      this.placeNode({ x: 0, y: 0 })
    }, { signal: listeners.signal })
    this.emptyImportButton?.addEventListener('click', () => this.triggerFileImport(), { signal: listeners.signal })
    this.copyGraphJsonButton?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(this.getGraphDumpText())
        this.setStatus('Graph JSON copied.', { transient: true })
      } catch {
        this.setStatus('Could not copy graph JSON.', { transient: true })
      }
    }, { signal: listeners.signal })
    this.downloadGraphJsonButton?.addEventListener('click', () => this.downloadGraph(), { signal: listeners.signal })
    this.importGraphFileButton?.addEventListener('click', () => this.triggerFileImport(), { signal: listeners.signal })
    this.importGraphJsonButton?.addEventListener('click', () => {
      void this.handleModalJsonImport()
    }, { signal: listeners.signal })
    this.importGraphInput?.addEventListener('change', () => {
      const file = this.importGraphInput?.files?.[0]
      if (this.importGraphInput) {
        // Clear immediately so importing the same file again still fires `change`.
        this.importGraphInput.value = ''
      }
      if (file) {
        void this.handleFileImport(file)
      }
    }, { signal: listeners.signal })
    if (this.graphDump instanceof HTMLTextAreaElement) {
      this.graphDump.addEventListener('input', () => {
        this.setImportError('')
      }, { signal: listeners.signal })
    }

    const hasTransferFiles = (event: DragEvent): boolean =>
      Array.from(event.dataTransfer?.types ?? []).includes('Files')

    this.viewport.addEventListener('dragenter', (event) => {
      if (!hasTransferFiles(event)) {
        return
      }
      event.preventDefault()
      this.fileDragDepth += 1
      this.viewport.classList.add('graph-viewport--drop-target')
    }, { signal: listeners.signal })
    this.viewport.addEventListener('dragover', (event) => {
      if (!hasTransferFiles(event)) {
        return
      }
      event.preventDefault()
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = 'copy'
      }
      this.viewport.classList.add('graph-viewport--drop-target')
    }, { signal: listeners.signal })
    this.viewport.addEventListener('dragleave', (event) => {
      if (!hasTransferFiles(event)) {
        return
      }
      this.fileDragDepth = Math.max(0, this.fileDragDepth - 1)
      if (this.fileDragDepth === 0) {
        this.viewport.classList.remove('graph-viewport--drop-target')
      }
    }, { signal: listeners.signal })
    this.viewport.addEventListener('drop', (event) => {
      if (!hasTransferFiles(event)) {
        return
      }
      event.preventDefault()
      this.fileDragDepth = 0
      this.viewport.classList.remove('graph-viewport--drop-target')
      const file = event.dataTransfer?.files?.[0]
      if (file) {
        void this.handleFileImport(file)
      }
    }, { signal: listeners.signal })

    this.connectModeButton.addEventListener('click', () => {
      this.selection.toggleConnectMode()
    }, { signal: listeners.signal })
    this.editSelectedButton.addEventListener('click', () => this.selection.editSelection(), { signal: listeners.signal })
    this.deleteSelectedButton.addEventListener('click', () => {
      this.selection.deleteSelection()
      this.focusAddNode()
    }, { signal: listeners.signal })
    this.insertSelectedButton.addEventListener('click', () => {
      this.selection.insertSelectedEdge()
      this.focusAddNode()
    }, { signal: listeners.signal })
    this.zoomInButton.addEventListener('click', () => this.canvas.zoomIn(), { signal: listeners.signal })
    this.zoomOutButton.addEventListener('click', () => this.canvas.zoomOut(), { signal: listeners.signal })
    this.fitGraphButton.addEventListener('click', () => {
      this.canvas.fitToScreen()
    }, { signal: listeners.signal })
    this.undoButton?.addEventListener('click', () => this.undo(), { signal: listeners.signal })
    this.redoButton?.addEventListener('click', () => this.redo(), { signal: listeners.signal })
    this.clearClipboardButton?.addEventListener('click', () => {
      this.clearClipboard()
      this.setStatus('Clipboard cleared.', { transient: true })
    }, { signal: listeners.signal })

    // Label edits update the model in GraphInteractionController, so capture
    // the pre-edit state here and commit when the label actually changes.
    this.container.addEventListener('label-edit-start', () => {
      this.pendingLabelSnapshot = this.history.capture()
      this.editingLabel = true
      this.syncSelectionBar()
    }, { signal: listeners.signal })
    this.container.addEventListener('label-edit-end', () => {
      this.editingLabel = false
      this.syncSelectionBar()
      // `label-edit-end` fires synchronously before `label-change`, so clear on
      // the microtask queue to discard cancelled or unchanged edits without
      // clearing a real change before `label-change` commits it.
      queueMicrotask(() => {
        this.pendingLabelSnapshot = undefined
      })
    }, { signal: listeners.signal })
    this.container.addEventListener('label-change', () => {
      const before = this.pendingLabelSnapshot
      this.pendingLabelSnapshot = undefined
      if (before) {
        this.history.commit(`Edit ${this.itemLabel} label`, 'Label restored.', before)
      }
    }, { signal: listeners.signal })

    // Import versioned payloads pasted from another tab, or fall back to the
    // in-memory clipboard when the system payload is unrelated or unavailable.
    document.addEventListener('paste', (event) => {
      if (isEditablePath(event.composedPath())) {
        return
      }
      if (document.querySelector('.modal.show')
        || document.querySelector('.dropdown-menu[role="menu"]:not([hidden])')) {
        return
      }
      this.pasteHandledByEvent = true
      window.clearTimeout(this.pasteFallbackTimer)
      this.pasteFallbackTimer = undefined
      const text = event.clipboardData?.getData('text/plain')
      const imported = Boolean(text && this.clipboard.importText(text))
      if (!imported && !this.clipboard.hasContent) {
        this.setStatus('Nothing to paste.', { transient: true })
        return
      }
      event.preventDefault()
      void this.selection.paste()
    }, { signal: listeners.signal })

    this.showGraphButton?.addEventListener('click', () => this.showGraph(), { signal: listeners.signal })
    this.toggleShortcutsButton?.addEventListener('click', () => this.toggleShortcuts(), { signal: listeners.signal })
    this.closeShortcutsButton?.addEventListener('click', () => this.setShortcutsVisible(false), { signal: listeners.signal })
    this.layoutDirectionSelect.addEventListener('change', () => {
      const value = this.layoutDirectionSelect.value as LayoutDirection
      writeStoredLayoutDirection(value)
      this.canvas.setLayoutDirection(value)
      this.syncLayoutIcons()
      this.setStatus(`Layout: ${value.toLowerCase()}.`, { transient: true })
    }, { signal: listeners.signal })
    this.layoutAlgorithmSelect.addEventListener('change', () => {
      const value = this.layoutAlgorithmSelect.value as LayoutAlgorithm
      writeStoredLayoutAlgorithm(value)
      this.canvas.setLayoutAlgorithm(value)
      this.syncLayoutIcons()
      this.setStatus(`Algorithm: ${value}.`, { transient: true })
    }, { signal: listeners.signal })

    document.addEventListener('keydown', (event) => this.handleGlobalKeydown(event), { signal: listeners.signal })
    if (this.storageKey) {
      window.addEventListener('beforeunload', () => {
        saveStoredGraph(this.storageKey!, this.graph, this.storage)
      }, { signal: listeners.signal })
    }

    this.canvas.mount()
    this.marquee.mount()
    this.selectionBar?.mount()

    const panel = this.shortcutsPanel
    if (panel) {
      const stored = this.readShortcutsPreference()
      const isSmall = window.matchMedia('(max-width: 767px)').matches
      // Touch-first devices should start with the panel closed even when wide
      // (tablets) or when a desktop-sized window persisted it open.
      const isTouchFirst = window.matchMedia('(hover: none), (pointer: coarse)').matches
      const visible = stored === null ? !isSmall && !isTouchFirst : stored === 'true' && !isTouchFirst
      this.setShortcutsVisible(visible)
    }
    this.syncAddNodeButton()
    this.syncLayoutIcons()
    this.syncHistoryButtons()
    this.syncClipboardStatus()
    this.syncSelectionBar()
  }

  private syncHistoryButtons(): void {
    const canUndo = this.history.canUndo
    const canRedo = this.history.canRedo
    const statusRow = this.actionStatus.closest('.graph-status-row')
    const history = statusRow?.querySelector<HTMLElement>('[data-graph-role="history"], #graph-history')
    if (history) {
      history.hidden = !canUndo && !canRedo
    }
    statusRow?.classList.toggle('graph-status-row--has-undo', canUndo || canRedo)

    if (this.undoButton) {
      this.undoButton.disabled = !canUndo
      const shortcut = `${this.modKey}Z`
      const title = canUndo && this.history.undoLabel
        ? `Undo ${this.history.undoLabel.toLowerCase()} (${shortcut})`
        : `Undo (${shortcut})`
      this.undoButton.title = title
      this.undoButton.setAttribute('aria-label', title)
    }
    if (this.redoButton) {
      this.redoButton.disabled = !canRedo
      const shortcut = `${this.modKey}Shift+Z`
      const title = canRedo && this.history.redoLabel
        ? `Redo ${this.history.redoLabel.toLowerCase()} (${shortcut})`
        : `Redo (${shortcut})`
      this.redoButton.title = title
      this.redoButton.setAttribute('aria-label', title)
    }
  }

  private syncLayoutIcons(): void {
    const direction = this.layoutDirectionSelect.value as LayoutDirection
    const algorithm = this.layoutAlgorithmSelect.value as LayoutAlgorithm
    this.setIconClass(this.layoutDirectionIcon, layoutDirectionIcons[direction] ?? 'bi-arrows-move')
    this.setIconClass(this.layoutAlgorithmIcon, layoutAlgorithmIcons[algorithm] ?? 'bi-diagram-3')
  }

  private setIconClass(icon: HTMLElement | null, iconClass: string): void {
    if (!icon) {
      return
    }
    // Keep any non-icon classes (spacing, sizing) on the element.
    for (const className of [...icon.classList]) {
      if (className.startsWith('bi-')) {
        icon.classList.remove(className)
      }
    }
    icon.classList.add(iconClass)
  }

  private toggleAddNodePlacement(): void {
    if (this.selection.selectionType === 'edge') {
      this.selection.insertSelectedEdge()
      this.focusAddNode()
      return
    }
    this.pendingAddNode = !this.pendingAddNode
    this.syncAddNodeButton()
    const cancelMessage = `${this.itemLabelCapitalized} placement canceled.`
    const placingMessage = this.coarsePointer
      ? `Tap an empty area to place the ${this.itemLabel}. Tap Add again to cancel.`
      : `Click an empty area to place the ${this.itemLabel}. Press Esc to cancel.`
    this.setStatus(this.pendingAddNode ? placingMessage : cancelMessage)
    if (!this.pendingAddNode) {
      window.setTimeout(() => {
        if (!this.pendingAddNode && this.actionStatus.textContent === cancelMessage) {
          this.actionStatus.textContent = ''
        }
      }, actionStatusDurationMs)
    }
  }

  /** Add a node, render it, select it, and prompt for its label. */
  private placeNode(position: GraphPosition): void {
    const before = this.history.capture()
    const node = this.graph.addNode(position)
    this.history.commit(`Add ${this.itemLabel}`, `Added ${this.itemLabel} removed.`, before)
    this.setStatus(`${this.itemLabelCapitalized} added.`, { transient: true })
    this.canvas.render().then(() => {
      if (this.disposed || !this.graph.getNode(node.id)) {
        return
      }
      this.selection.selectNode(node.id)
      this.canvas.getNodeElement(node.id)?.editLabel()
    }).catch(console.error)
  }

  private showGraph(): void {
    if (!this.graphModal) {
      return
    }
    this.setGraphDumpText(this.exportJson())
    this.setImportError('')
    this.graphModal.show()
  }

  exportJson(): string {
    return exportGraphJson(this.graph)
  }

  downloadGraph(filename = this.exportFilename): void {
    const blob = new Blob([this.exportJson()], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    link.style.display = 'none'
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    this.setStatus('Graph exported.', { transient: true })
  }

  async importGraphJson(text: string): Promise<GraphImportResult> {
    const result = parseGraphJson(text)
    if (!result.ok) {
      return result
    }

    if (this.pendingAddNode) {
      this.pendingAddNode = false
      this.syncAddNodeButton()
    }
    this.pendingLabelSnapshot = undefined
    this.editingLabel = false
    this.selection.clear()

    const before = this.history.capture()
    this.graph.replace(result.data.nodes, result.data.edges)
    this.history.commit('Import graph', 'Previous graph restored.', before)

    try {
      await this.canvas.render()
    } catch (error) {
      console.error(error)
      this.setStatus('Graph imported, but the canvas could not be rendered.')
      return result
    }

    if (!this.disposed) {
      if (this.graph.nodes.length > 0) {
        this.canvas.fitToScreen()
      }
      const nodeCount = result.data.nodes.length
      const edgeCount = result.data.edges.length
      const nodeWord = nodeCount === 1 ? 'node' : 'nodes'
      const edgeWord = edgeCount === 1 ? 'edge' : 'edges'
      const statusMessage = nodeCount === 0
        ? 'Imported empty graph.'
        : `Imported ${nodeCount} ${nodeWord} and ${edgeCount} ${edgeWord}.`
      // Set status after fitToScreen() so zoom feedback does not overwrite it.
      this.setStatus(statusMessage, { transient: true })
    }

    return result
  }

  async importGraphFile(file: File): Promise<GraphImportResult> {
    if (file.size > maxImportFileSizeBytes) {
      return { ok: false, error: 'File is too large to import (max 5 MB).' }
    }

    let text: string
    try {
      text = await file.text()
    } catch {
      return { ok: false, error: 'Could not read the selected file.' }
    }

    return this.importGraphJson(text)
  }

  private triggerFileImport(): void {
    this.importGraphInput?.click()
  }

  private async handleFileImport(file: File): Promise<void> {
    const result = await this.importGraphFile(file)
    const modalOpen = Boolean(this.graphModalElement?.classList.contains('show'))
    if (result.ok) {
      this.setImportError('')
      if (modalOpen) {
        this.graphModal?.hide()
      }
      return
    }

    if (modalOpen) {
      this.setImportError(result.error)
    } else {
      this.setStatus(`Import failed: ${result.error}`)
    }
  }

  private async handleModalJsonImport(): Promise<void> {
    const result = await this.importGraphJson(this.getGraphDumpText())
    if (result.ok) {
      this.setImportError('')
      this.graphModal?.hide()
      return
    }
    this.setImportError(result.error)
  }

  private getGraphDumpText(): string {
    if (!this.graphDump) {
      return ''
    }
    return this.graphDump instanceof HTMLTextAreaElement
      ? this.graphDump.value
      : (this.graphDump.textContent ?? '')
  }

  private setGraphDumpText(value: string): void {
    if (!this.graphDump) {
      return
    }
    if (this.graphDump instanceof HTMLTextAreaElement) {
      this.graphDump.value = value
    } else {
      this.graphDump.textContent = value
    }
  }

  private setImportError(message: string): void {
    if (!this.graphImportError) {
      return
    }
    this.graphImportError.textContent = message
    this.graphImportError.hidden = message.length === 0
  }

  private handleGlobalKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.altKey) {
      return
    }

    // Ignore when typing in a field. composedPath() pierces shadow DOM, so
    // the edit <input> inside a graph-node is detected (event.target would be
    // retargeted to the host).
    if (isEditablePath(event.composedPath())) {
      return
    }

    // Do not hijack keys while the modal or context menu is open; they own
    // their own keyboard handling (Escape, arrows, etc.).
    if (document.querySelector('.modal.show')
      || document.querySelector('.dropdown-menu[role="menu"]:not([hidden])')) {
      return
    }

    if (event.ctrlKey || event.metaKey) {
      const key = event.key.toLowerCase()
      if (key === 'z') {
        event.preventDefault()
        if (event.shiftKey) {
          this.redo()
        } else {
          this.undo()
        }
        return
      }
      if (key === 'y' && !event.shiftKey) {
        event.preventDefault()
        this.redo()
        return
      }
      if (event.shiftKey) {
        return
      }
      if (key === 'a') {
        event.preventDefault()
        this.selectAll()
        return
      }
      if (key === 'c') {
        if (this.hasTextSelection()) {
          return
        }
        event.preventDefault()
        this.selection.copySelection()
        return
      }
      if (key === 'x') {
        event.preventDefault()
        this.cutSelection()
        return
      }
      if (key === 'v') {
        // Let the browser dispatch `paste` first so cross-tab clipboard data
        // wins; fall back to the in-memory clipboard if no `paste` arrives.
        this.pasteHandledByEvent = false
        window.clearTimeout(this.pasteFallbackTimer)
        this.pasteFallbackTimer = window.setTimeout(() => {
          this.pasteFallbackTimer = undefined
          if (!this.disposed && !this.pasteHandledByEvent) {
            void this.selection.paste()
          }
        }, 0)
        return
      }
      if (key === 'd') {
        event.preventDefault()
        this.selection.duplicateSelection()
      }
      return
    }

    switch (event.key) {
      case 'n':
      case 'N':
        event.preventDefault()
        this.toggleAddNodePlacement()
        break
      case 'Delete':
      case 'Backspace':
        event.preventDefault()
        this.selection.deleteSelection()
        this.focusAddNode()
        break
      case 'e':
      case 'E':
        event.preventDefault()
        this.selection.editSelection()
        break
      case 'c':
      case 'C':
        event.preventDefault()
        if (!this.selection.selectedNodeId) {
          this.setStatus(
            this.selection.selectionType === 'node'
              ? `Select a single ${this.itemLabel} to connect.`
              : `Select a ${this.itemLabel} first, then press C to connect.`,
            { transient: true },
          )
          break
        }
        this.selection.toggleConnectMode()
        break
      case 'f':
      case 'F':
        event.preventDefault()
        this.canvas.fitToScreen()
        this.setStatus('Fit graph to view.', { transient: true })
        break
      case '+':
      case '=':
        event.preventDefault()
        this.canvas.zoomIn()
        break
      case '-':
        event.preventDefault()
        this.canvas.zoomOut()
        break
      case 'g':
      case 'G':
        event.preventDefault()
        this.showGraph()
        break
      case 'Escape':
        if (this.pendingAddNode) {
          this.pendingAddNode = false
          this.syncAddNodeButton()
          this.setStatus(`${this.itemLabelCapitalized} placement canceled.`, { transient: true })
          break
        }
        this.selection.clear()
        this.setStatus('Selection cleared.', { transient: true })
        break
      case '?':
        event.preventDefault()
        this.toggleShortcuts()
        break
      default:
        break
    }
  }

  private toggleShortcuts(): void {
    if (this.shortcutsPanel) {
      this.setShortcutsVisible(this.shortcutsPanel.hidden)
    }
  }

  private setShortcutsVisible(visible: boolean): void {
    const panel = this.shortcutsPanel
    if (!panel) return
    panel.hidden = !visible
    this.toggleShortcutsButton?.setAttribute('aria-expanded', String(visible))
    this.writeShortcutsPreference(visible)
  }

  private readShortcutsPreference(): string | null {
    try {
      return localStorage.getItem('graph-shortcuts-visible')
    } catch {
      return null
    }
  }

  private writeShortcutsPreference(visible: boolean): void {
    try {
      localStorage.setItem('graph-shortcuts-visible', String(visible))
    } catch {
      // Ignore restricted or full storage.
    }
  }

  private syncAddNodeButton(): void {
    this.addNodeButton.classList.toggle('active', this.pendingAddNode)
    this.addNodeButton.setAttribute('aria-pressed', String(this.pendingAddNode))
    this.addNodeButton.title = this.pendingAddNode
      ? this.coarsePointer ? `Cancel adding ${this.itemLabel}` : `Cancel add ${this.itemLabel} (Esc)`
      : this.coarsePointer ? `Add ${this.itemLabel}` : `Add ${this.itemLabel} (N)`
    this.syncSelectionBar()
  }

  dispose(): void {
    if (this.disposed) {
      return
    }
    this.disposed = true
    this.longPress.dispose()
    window.clearTimeout(this.statusTimer)
    this.statusTimer = undefined
    window.clearTimeout(this.pasteFallbackTimer)
    this.pasteFallbackTimer = undefined
    this.unsubscribeHistory?.()
    this.unsubscribeHistory = undefined
    this.unsubscribeClipboard?.()
    this.unsubscribeClipboard = undefined
    this.listenerController?.abort()
    this.fileDragDepth = 0
    this.viewport.classList.remove('graph-viewport--drop-target')
    this.selectionBar?.dispose()
    this.root.classList.remove('graph-editor--has-selection-bar')
    this.contextMenu.dispose()
    this.graphModal?.dispose()
    this.marquee.dispose()
    this.canvas.dispose()
    if (this.renderedShell) {
      this.root.replaceChildren()
      this.root.classList.remove('graph-editor')
    }
  }

  private showContextMenu(event: MouseEvent): void {
    if (this.longPress.didHandleLongPress) {
      event.preventDefault()
      return
    }

    event.preventDefault()
    this.showContextMenuAt(event.composedPath(), event.clientX, event.clientY)
  }

  private showContextMenuAt(path: EventTarget[], x: number, y: number): void {
    const edge = edgeFromPath(path)
    const node = nodeFromPathOrPoint(path, this.container, x, y)

    if (node) {
      this.showNodeContextMenu(node, x, y)
    } else if (edge?.dataset.edgeId) {
      this.showEdgeContextMenu(edge, x, y)
    } else {
      const point = this.canvas.canvasPointFromClient(x, y)
      if (!point) {
        return
      }
      const position = unclampedNodePositionFromCenter(point)
      this.contextMenu.show([
        ...(this.clipboard.hasContent
          ? [{
            label: `Paste ${this.formatClipboardTarget()}`,
            action: { type: 'paste' as const, position },
            shortcut: this.shortcutHint('V'),
          }]
          : []),
        {
          label: `Add ${this.itemLabel}`,
          action: { type: 'add-node', position },
          shortcut: this.shortcutHint('N', false),
        },
      ], x, y, this.addNodeButton)
    }
  }

  private setStatus(message: string, options: { transient?: boolean } = {}): void {
    this.actionStatus.textContent = message
    window.clearTimeout(this.statusTimer)
    this.statusTimer = undefined
    const transient = options.transient || message.startsWith('Zoom ')
    // Transient feedback clears after a short delay so it does not linger and
    // mask the latest action status. Only clear if the message is still current.
    if (transient && message) {
      this.statusTimer = window.setTimeout(() => {
        this.statusTimer = undefined
        if (this.actionStatus.textContent === message) {
          this.actionStatus.textContent = ''
        }
      }, message.startsWith('Zoom ') ? zoomStatusDurationMs : actionStatusDurationMs)
    }
  }

  private setSelectionStatus(message: string): void {
    if (this.selectionStatus) {
      this.selectionStatus.textContent = message
    }
  }

  private showNodeContextMenu(node: HTMLElementTagNameMap['graph-node'], x: number, y: number): void {
    const bounds = node.getBoundingClientRect()
    const menuX = x || bounds.left
    const menuY = y || bounds.bottom
    if (this.selection.isNodeSelected(node.id) && this.selection.selectedNodeIds.length > 1) {
      const count = this.selection.selectedNodeIds.length
      this.contextMenu.show([
        { label: `Copy ${count} ${this.itemsLabel}`, action: { type: 'copy-node' }, shortcut: this.shortcutHint('C'), restoreFocus: true },
        { label: `Cut ${count} ${this.itemsLabel}`, action: { type: 'cut-node' }, shortcut: this.shortcutHint('X') },
        { label: `Duplicate ${count} ${this.itemsLabel}`, action: { type: 'duplicate-node' }, shortcut: this.shortcutHint('D') },
        {
          label: `Delete ${count} ${this.itemsLabel}`,
          action: { type: 'delete-selection' },
          destructive: true,
          shortcut: this.shortcutHint('Del', false),
          dividerBefore: true,
        },
      ], menuX, menuY, node)
      return
    }

    this.selection.selectNode(node.id)
    this.contextMenu.show([
      { label: 'Edit label', action: { type: 'edit-node', nodeId: node.id }, shortcut: this.shortcutHint('E', false) },
      { label: `Copy ${this.itemLabel}`, action: { type: 'copy-node' }, shortcut: this.shortcutHint('C'), dividerBefore: true, restoreFocus: true },
      { label: `Cut ${this.itemLabel}`, action: { type: 'cut-node' }, shortcut: this.shortcutHint('X') },
      { label: `Duplicate ${this.itemLabel}`, action: { type: 'duplicate-node' }, shortcut: this.shortcutHint('D') },
      ...(this.clipboard.hasContent
        ? [{ label: `Paste ${this.formatClipboardTarget()} after`, action: { type: 'paste-after-node' as const, nodeId: node.id } }]
        : []),
      { label: 'Connect from here', action: { type: 'connect-node', nodeId: node.id }, shortcut: this.shortcutHint('C', false), dividerBefore: true },
      { label: `Delete ${this.itemLabel}`, action: { type: 'delete-node', nodeId: node.id }, destructive: true, shortcut: this.shortcutHint('Del', false), dividerBefore: true },
    ], menuX, menuY, node)
  }

  private showEdgeContextMenu(edge: SVGPathElement, x: number, y: number): void {
    const edgeId = edge.dataset.edgeId
    if (!edgeId) {
      return
    }

    this.selection.selectEdge(edgeId)
    const bounds = edge.getBoundingClientRect()
    this.contextMenu.show([
      { label: `Insert ${this.itemLabel}`, action: { type: 'insert-node', edgeId }, shortcut: this.shortcutHint('N', false) },
      ...(this.clipboard.hasContent
        ? [{ label: `Paste ${this.formatClipboardTarget()} here`, action: { type: 'paste-on-edge' as const, edgeId }, shortcut: this.shortcutHint('V') }]
        : []),
      { label: 'Delete edge', action: { type: 'delete-edge', edgeId }, destructive: true, shortcut: this.shortcutHint('Del', false), dividerBefore: true },
    ], x || bounds.left, y || bounds.bottom, edge)
  }

  private handleContextAction(action: GraphEditorAction): void {
    switch (action.type) {
      case 'edit-node':
        this.canvas.getNodeElement(action.nodeId)?.editLabel()
        break
      case 'connect-node':
        this.selection.selectNode(action.nodeId)
        this.selection.startConnectMode(action.nodeId)
        break
      case 'delete-node':
        this.selection.deleteNode(action.nodeId)
        this.focusAddNode()
        break
      case 'delete-selection':
        this.selection.deleteSelection()
        this.focusAddNode()
        break
      case 'delete-edge':
        this.selection.deleteEdge(action.edgeId)
        this.focusAddNode()
        break
      case 'insert-node': {
        this.selection.insertEdgeById(action.edgeId)
        this.focusAddNode()
        break
      }
      case 'add-node': {
        this.placeNode(action.position)
        break
      }
      case 'copy-node':
        this.copySelection()
        break
      case 'cut-node':
        this.cutSelection()
        break
      case 'duplicate-node':
        this.duplicateSelection()
        break
      case 'paste':
        void this.selection.paste({ standalone: true, position: action.position })
        break
      case 'paste-on-edge':
        void this.pasteOnEdge(action.edgeId)
        break
      case 'paste-after-node':
        void this.pasteAfterNode(action.nodeId)
        break
    }
  }

  private handleCanvasClick(event: MouseEvent): void {
    const path = event.composedPath()
    const node = nodeFromPathOrPoint(path, this.container, event.clientX, event.clientY)
    const edge = edgeFromPath(path)

    if (this.pendingAddNode) {
      if (!node && !edge) {
        const point = this.canvas.canvasPointFromClient(event.clientX, event.clientY)
        if (point) {
          this.pendingAddNode = false
          this.syncAddNodeButton()
          this.placeNode(nodePositionFromCenter(point))
          return
        }
      }
      // Clicked something else while placing: cancel placement without clearing the
      // clicked target's normal behavior.
      this.pendingAddNode = false
      this.syncAddNodeButton()
      this.setStatus(`${this.itemLabelCapitalized} placement canceled.`, { transient: true })
    }
    this.selection.handleCanvasClick(event, node, edge)
  }

  private focusAddNode(): void {
    this.addNodeButton.focus()
  }

  copySelection(): void {
    this.selection.copySelection()
  }

  cutSelection(): void {
    if (this.selection.cutSelection()) {
      this.focusAddNode()
    }
  }

  paste(options?: { standalone?: boolean; position?: GraphPosition }): Promise<void> {
    return this.selection.paste(options)
  }

  pasteOnEdge(edgeId: string): Promise<void> {
    return this.selection.pasteOnEdge(edgeId)
  }

  pasteAfterNode(nodeId: string): Promise<void> {
    return this.selection.pasteAfterNode(nodeId)
  }

  selectAll(): void {
    if (this.selection.selectAllNodes()) {
      this.setStatus(`Selected all ${this.graph.nodes.length} ${this.itemsLabel}.`, { transient: true })
    }
  }

  clearClipboard(): void {
    this.clipboard.clear()
  }

  duplicateSelection(): void {
    this.selection.duplicateSelection()
  }

  undo(): void {
    this.applyHistoryStep('undo')
  }

  redo(): void {
    this.applyHistoryStep('redo')
  }

  private applyHistoryStep(direction: 'undo' | 'redo'): void {
    this.pendingLabelSnapshot = undefined
    this.editingLabel = false
    const beforeSignatures = new Map(
      this.graph.nodes.map((node) => [node.id, `${node.label}|${node.position?.x},${node.position?.y}`]),
    )
    const activeElement = typeof document !== 'undefined' ? document.activeElement : null
    const triggerButton = direction === 'undo' ? this.undoButton : this.redoButton
    const siblingButton = direction === 'undo' ? this.redoButton : this.undoButton
    const triggerHadFocus = Boolean(triggerButton && activeElement === triggerButton)

    const entry = direction === 'undo' ? this.history.undo() : this.history.redo()
    if (!entry) {
      this.syncSelectionBar()
      this.setStatus(direction === 'undo' ? 'Nothing to undo.' : 'Nothing to redo.', { transient: true })
      return
    }

    if (direction === 'undo' && entry.cut && this.clipboard.kind === 'cut') {
      this.clipboard.consumeCut()
    }
    this.selection.clear()
    if (triggerHadFocus && triggerButton?.disabled && siblingButton && !siblingButton.disabled) {
      siblingButton.focus()
    }

    const changedIds = this.graph.nodes
      .filter((node) => beforeSignatures.get(node.id) !== `${node.label}|${node.position?.x},${node.position?.y}`)
      .map((node) => node.id)

    this.canvas.render().then(() => {
      if (this.disposed || changedIds.length === 0) {
        return
      }
      this.canvas.highlightNodes(changedIds)
      requestAnimationFrame(() => this.canvas.revealNodes(changedIds))
    }).catch(console.error)

    const status = direction === 'undo'
      ? entry.message
      : `Redo: ${entry.label.toLowerCase()}.`
    this.setStatus(status, { transient: true })
  }

  private get itemLabelCapitalized(): string {
    return this.itemLabel.length === 0
      ? 'Node'
      : `${this.itemLabel[0].toUpperCase()}${this.itemLabel.slice(1)}`
  }

  private syncClipboardStatus(): void {
    if (!this.clipboardStatus) {
      return
    }
    const summary = this.clipboard.summary
    if (!summary) {
      this.clipboardStatus.hidden = true
      this.clipboardStatus.classList.remove('graph-clipboard-status--cut')
      if (this.clipboardLabel) {
        this.clipboardLabel.textContent = ''
      }
      return
    }
    const prefix = summary.kind === 'cut' ? 'Cut' : 'Copied'
    const text = summary.count === 1
      ? `${prefix}: "${this.truncateLabel(summary.firstLabel)}"`
      : `${prefix}: ${summary.count} ${this.itemsLabel}`
    this.clipboardStatus.hidden = false
    this.clipboardStatus.classList.toggle('graph-clipboard-status--cut', summary.kind === 'cut')
    if (this.clipboardLabel) {
      this.clipboardLabel.textContent = text
    }
  }

  private truncateLabel(label: string, maxLength = 22): string {
    return label.length > maxLength ? `${label.slice(0, maxLength - 1)}…` : label
  }

  private formatClipboardTarget(): string {
    const summary = this.clipboard.summary
    if (!summary) {
      return this.itemLabel
    }
    return summary.count === 1
      ? `"${this.truncateLabel(summary.firstLabel)}"`
      : `${summary.count} ${this.itemsLabel}`
  }

  private shortcutHint(key: string, withMod = true): string | undefined {
    if (this.coarsePointer) {
      return undefined
    }
    return withMod ? `${this.modKey}${key}` : key
  }

  private syncSelectionBar(): void {
    this.selectionBar?.update({
      selectionType: this.selection.selectionType,
      selectedNodeCount: this.selection.selectedNodeIds.length,
      canUndo: this.history.canUndo,
      canRedo: this.history.canRedo,
      undoCount: this.history.undoCount,
      redoCount: this.history.redoCount,
      undoLabel: this.history.undoLabel,
      redoLabel: this.history.redoLabel,
      hasClipboard: this.clipboard.hasContent,
      clipboardKind: this.clipboard.kind,
      clipboardSummary: this.clipboard.hasContent ? this.formatClipboardTarget() : undefined,
      pendingAddNode: this.pendingAddNode,
      editingLabel: this.editingLabel,
    })
  }

  private handleSelectionBarAction(action: SelectionBarAction): void {
    switch (action) {
      case 'undo':
        this.undo()
        break
      case 'redo':
        this.redo()
        break
      case 'edit':
        this.selection.editSelection()
        break
      case 'copy':
        this.copySelection()
        break
      case 'cut':
        this.selection.cutSelection()
        break
      case 'paste':
        void this.paste()
        break
      case 'insert':
        this.selection.insertSelectedEdge()
        break
      case 'delete':
        this.selection.deleteSelection()
        break
      case 'add':
        this.toggleAddNodePlacement()
        break
    }
  }

  /** Backwards-compatible alias for the original single-level undo method. */
  undoLast(): void {
    this.undo()
  }

  /** Re-run node decorators, ARIA labels, and label truncation checks across rendered nodes. */
  refreshNodes(): void {
    this.canvas.refreshNodes()
  }

  /**
   * Run a consumer-level mutation as one undoable action. The library records
   * the graph snapshot and relies on the caller to perform the mutation.
   */
  recordHistory(label: string, message: string, mutate: () => void): void {
    this.history.record(label, message, mutate)
  }

  private hasTextSelection(): boolean {
    const selection = window.getSelection()
    return Boolean(selection && !selection.isCollapsed && selection.toString().trim().length > 0)
  }
}
