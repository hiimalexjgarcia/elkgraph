import type { Graph, GraphNode, GraphPosition } from '../graph/graph'
import { GraphHistory, type GraphSnapshot } from '../graph/graph-history'
import type { GraphImportResult } from '../graph/graph-serialization'
import { nodePositionFromCenter, unclampedNodePositionFromCenter } from '../graph/node-geometry'
import { algorithmSupportsDirection, type LayoutAlgorithm, type LayoutDirection } from '../layout/elk-layout'
import { GraphCanvas, type NodeDecorator, type NodeDecorationContext } from '../canvas/graph-canvas'
import type { NodeDetailsContent } from '../canvas/node-details-popover'
import { InputModalityTracker } from '../dom/input-modality'
import { edgeFromPath, isInteractivePath, isViewportOverlayPath, nodeFromPath, nodeFromPathOrPoint } from '../dom/interaction'
import {
  readStoredLayoutAlgorithm,
  readStoredLayoutDirection,
  saveStoredGraph,
  writeStoredLayoutAlgorithm,
  writeStoredLayoutDirection,
  type StorageLike,
} from '../dom/storage'
import { GraphClipboard, type ClipboardFragmentKind } from './clipboard'
import { GraphClipboardActions } from './clipboard-actions'
import {
  buildCanvasMenuItems,
  buildEdgeMenuItems,
  buildNodeMenuItems,
  GraphContextMenu,
  type GraphEditorMenuAction,
} from './context-menu'
import { queryEditorElement, resolveEditorElements, type EditorElements } from './editor-elements'
import {
  formatClipboardStatus,
  formatClipboardTarget,
  resolveEditorLabels,
  type ResolvedEditorLabels,
} from './editor-labels'
import { renderGraphEditorShell, type GraphEditorTemplateOptions } from './editor-template'
import { GraphImportExportController } from './import-export-controller'
import { LongPressDetector } from './long-press-detector'
import { GraphMarqueeSelectionController } from './marquee-controller'
import { GraphSelectionBar, type SelectionBarAction } from './selection-bar'
import { GraphSelectionController } from './selection-controller'
import { GraphShortcutsController } from './shortcuts-controller'
import { GraphToolbarOverflow } from './toolbar-overflow'

/** How long the transient "Zoom N%" status stays before it is cleared. */
const zoomStatusDurationMs = 1500
const actionStatusDurationMs = 2200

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
  /** Optional provider for details popover metadata and extra controls. */
  getNodeDetails?: (node: TNode, graph: Graph<TNode>, context?: NodeDecorationContext<TNode>) => NodeDetailsContent
  /** Set to `false` to disable the built-in details popover for nodes. */
  enableNodeDetailsPopover?: boolean
  /** Optional hook run on each newly created node during paste/duplicate. */
  transformPastedNode?: PastedNodeTransform<TNode>
}

function restoreSelectValue(select: HTMLSelectElement, value: string | undefined): void {
  if (value && Array.from(select.options).some((option) => option.value === value)) {
    select.value = value
  }
}

function setIconClass(icon: HTMLElement | null, iconClass: string): void {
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

export class GraphEditor<TNode extends GraphNode = GraphNode> {
  private readonly root: HTMLElement
  private readonly elements: EditorElements
  private readonly labels: ResolvedEditorLabels
  private readonly modKey: string
  private readonly renderedShell: boolean
  private readonly storageKey?: string
  private readonly storage?: StorageLike
  private readonly onGraphChange: () => void
  private readonly history: GraphHistory<TNode>
  private readonly clipboard: GraphClipboard
  private readonly canvas: GraphCanvas<TNode>
  private readonly selection: GraphSelectionController
  private readonly clipboardActions: GraphClipboardActions
  private readonly importExport: GraphImportExportController
  private readonly shortcuts: GraphShortcutsController
  private readonly marquee: GraphMarqueeSelectionController
  private readonly contextMenu: GraphContextMenu<GraphEditorMenuAction>
  private readonly selectionBar?: GraphSelectionBar
  private readonly toolbarOverflow?: GraphToolbarOverflow
  private readonly modality: InputModalityTracker
  private readonly enableNodeDetailsPopover: boolean
  private readonly hasNodeDetailsProvider: boolean
  private readonly longPress = new LongPressDetector({
    onLongPress: (path, x, y) => {
      this.canvas.suppressClickOnce()
      this.showContextMenuAt(path, x, y)
    },
    onTap: (event) => this.handleTouchTap(event),
  })

  private mounted = false
  private disposed = false
  private pendingAddNode = false
  private editingLabel = false
  private handledTouchTap = false
  private handledTouchTapTimer?: number
  private statusTimer?: number
  private pendingLabelSnapshot?: GraphSnapshot
  private listenerController?: AbortController
  private unsubscribeHistory?: () => void
  private unsubscribeClipboard?: () => void
  private unsubscribeModality?: () => void

  constructor(
    root: HTMLElement,
    private readonly graph: Graph<TNode>,
    options: GraphEditorOptions<TNode> = {},
  ) {
    this.root = root
    this.onGraphChange = options.onGraphChange ?? (() => {})
    this.storageKey = options.storageKey
    this.storage = options.storage
    this.labels = resolveEditorLabels(options.template?.labels)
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

    this.elements = resolveEditorElements(root)
    restoreSelectValue(this.elements.layoutDirectionSelect, readStoredLayoutDirection())
    restoreSelectValue(this.elements.layoutAlgorithmSelect, readStoredLayoutAlgorithm())
    this.enableNodeDetailsPopover = options.enableNodeDetailsPopover !== false
    this.hasNodeDetailsProvider = Boolean(options.getNodeDetails)
    this.modality = new InputModalityTracker(root)

    this.history = new GraphHistory(graph)
    this.clipboard = new GraphClipboard()
    this.canvas = new GraphCanvas<TNode>(
      this.elements.container,
      graph,
      this.elements.viewport,
      this.elements.surface,
      (message, statusOptions) => this.setStatus(message, statusOptions),
      (nodeId) => this.selection.selectNode(nodeId),
      {
        layoutDirection: this.elements.layoutDirectionSelect.value as LayoutDirection,
        layoutAlgorithm: this.elements.layoutAlgorithmSelect.value as LayoutAlgorithm,
        history: this.history,
        decorateNode: options.decorateNode,
        getNodeAriaLabel: options.getNodeAriaLabel,
        nodeRole: options.nodeRole,
        itemLabel: this.labels.item,
        getNodeDetails: options.getNodeDetails,
        enableNodeDetailsPopover: options.enableNodeDetailsPopover,
        isTouchMode: () => this.modality.isTouch,
        onZoomChange: (zoom) => this.syncZoomLevel(zoom),
      },
    )

    this.selection = new GraphSelectionController({
      container: this.elements.container,
      graph,
      canvas: this.canvas,
      history: this.history,
      labels: this.labels,
      isTouchMode: () => this.modality.isTouch,
      onBeforeEnterConnectMode: () => {
        if (this.pendingAddNode) {
          this.pendingAddNode = false
          this.syncAddNodeButton()
        }
      },
      onBeforeEnterMultiSelectMode: () => {
        if (this.pendingAddNode) {
          this.pendingAddNode = false
          this.syncAddNodeButton()
        }
      },
      buttons: {
        connect: this.elements.connectModeButton,
        multiSelect: this.elements.multiSelectModeButton,
        edit: this.elements.editSelectedButton,
        delete: this.elements.deleteSelectedButton,
        insert: this.elements.insertSelectedButton,
      },
      onSelectionChange: () => this.syncAddNodeButton(),
      onModeChange: () => this.syncSelectionBar(),
      onSelectionStatus: (message) => this.setSelectionStatus(message),
      onStatus: (message, statusOptions) => this.setStatus(message, statusOptions),
    })

    this.clipboardActions = new GraphClipboardActions({
      graph,
      canvas: this.canvas,
      history: this.history,
      clipboard: this.clipboard,
      labels: this.labels,
      transformPastedNode: options.transformPastedNode as
        ((node: GraphNode, kind: ClipboardFragmentKind) => void) | undefined,
      getSelectedEdgeId: () => this.selection.selectedEdgeId,
      onSelectNodes: (ids) => this.selection.selectNodes(ids),
      onClearSelection: () => this.selection.clearSelection(),
      onNodesRemoved: (ids) => {
        for (const id of ids) {
          this.selection.clearConnectSource(id)
        }
      },
      onStatus: (message, statusOptions) => this.setStatus(message, statusOptions),
    })

    this.importExport = new GraphImportExportController({
      graph,
      canvas: this.canvas,
      history: this.history,
      elements: this.elements,
      exportFilename: options.exportFilename,
      onBeforeImport: () => {
        if (this.pendingAddNode) {
          this.pendingAddNode = false
          this.syncAddNodeButton()
        }
        this.pendingLabelSnapshot = undefined
        this.editingLabel = false
        this.selection.clear()
      },
      onStatus: (message, statusOptions) => this.setStatus(message, statusOptions),
      isDisposed: () => this.disposed,
    })

    this.contextMenu = new GraphContextMenu<GraphEditorMenuAction>((action) => this.handleContextAction(action))

    this.shortcuts = new GraphShortcutsController({
      shortcutsPanel: this.elements.shortcutsPanel,
      toggleShortcutsButton: this.elements.toggleShortcutsButton,
      closeShortcutsButton: this.elements.closeShortcutsButton,
      labels: this.labels,
      selection: this.selection,
      clipboard: this.clipboard,
      clipboardActions: this.clipboardActions,
      canvas: this.canvas,
      isOverlayOpen: () => this.importExport.isModalOpen
        || this.contextMenu.isOpen
        || Boolean(this.toolbarOverflow?.isOpen)
        || Boolean(document.querySelector('.modal.show, .dropdown-menu[role="menu"]:not([hidden])')),
      onToggleAddNode: () => this.toggleAddNodePlacement(),
      onCancelPendingAddNode: () => this.cancelPendingAddNode(),
      onCancelMultiSelect: () => this.selection.cancelMultiSelectMode(),
      onOpenNodeDetails: () => this.openSelectedNodeDetails(),
      onUndo: () => this.undo(),
      onRedo: () => this.redo(),
      onSelectAll: () => this.selectAll(),
      onOpenJsonModal: () => this.importExport.openModal(),
      onFocusAddNode: () => this.focusAddNode(),
      onCutSelection: () => this.cutSelection(),
      onStatus: (message, statusOptions) => this.setStatus(message, statusOptions),
      isDisposed: () => this.disposed,
    })

    this.marquee = new GraphMarqueeSelectionController({
      viewport: this.elements.viewport,
      container: this.elements.container,
      getSelectedNodeIds: () => this.selection.selectedNodeIds,
      onSelectNodes: (ids) => this.selection.selectNodes(ids, { focus: false }),
      suppressClick: () => this.canvas.suppressClickOnce(),
    })

    if (this.elements.selectionBarElement) {
      this.selectionBar = new GraphSelectionBar(
        this.elements.selectionBarElement,
        (action) => this.handleSelectionBarAction(action),
      )
      this.root.classList.add('graph-editor--has-selection-bar')
    }

    if (this.elements.toolbar && this.elements.toolbarOverflowToggle && this.elements.toolbarOverflowMenu) {
      this.toolbarOverflow = new GraphToolbarOverflow({
        toolbar: this.elements.toolbar,
        toggleButton: this.elements.toolbarOverflowToggle,
        menu: this.elements.toolbarOverflowMenu,
      })
    }

    this.unsubscribeModality = this.modality.subscribe(() => {
      this.syncAddNodeButton()
    })

    this.unsubscribeHistory = this.history.subscribe(() => {
      this.syncHistoryButtons()
      this.syncEmptyGraphControls()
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
    const { signal } = listeners
    const { viewport, container } = this.elements

    // Bind to the viewport (not the canvas) so taps on empty space — which
    // land on the surface/viewport, outside #graph-canvas — still reach the
    // click/long-press handlers (e.g. Connect-mode "tap empty area").
    viewport.addEventListener('contextmenu', (event) => this.showContextMenu(event), { signal })
    viewport.addEventListener('click', (event) => {
      if (this.handledTouchTap) {
        this.handledTouchTap = false
        window.clearTimeout(this.handledTouchTapTimer)
        this.handledTouchTapTimer = undefined
        return
      }
      this.handleCanvasClick(event)
    }, { signal })
    viewport.addEventListener('dblclick', (event) => {
      const edge = edgeFromPath(event.composedPath())
      if (edge?.dataset.edgeId) {
        this.selection.selectEdge(edge.dataset.edgeId)
        this.selection.insertSelectedEdge()
        this.focusAddNode()
      }
    }, { signal })
    viewport.addEventListener('pointerdown', this.longPress.pointerDown, { capture: true, signal })
    // The viewport captures the pointer during pan/pinch, so listen for
    // move/up/cancel at the document level to still cancel the long-press.
    document.addEventListener('pointermove', this.longPress.pointerMove, { capture: true, signal })
    document.addEventListener('pointerup', this.longPress.pointerUp, { capture: true, signal })
    document.addEventListener('pointercancel', this.longPress.pointerCancel, { capture: true, signal })
    viewport.addEventListener('keydown', (event) => {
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
    }, { signal })

    this.elements.addNodeButton.addEventListener('click', () => this.toggleAddNodePlacement(), { signal })
    this.elements.emptyAddButton?.addEventListener('click', () => {
      // The empty state is only shown with no nodes, and layout positions the
      // new node, so a nominal position is enough.
      this.placeNode({ x: 0, y: 0 })
    }, { signal })
    this.elements.emptyUndoButton?.addEventListener('click', () => this.undo(), { signal })
    container.addEventListener('graph-rendered', () => this.syncEmptyGraphControls(), { signal })
    this.elements.connectModeButton.addEventListener('click', () => {
      this.selection.toggleConnectMode()
    }, { signal })
    this.elements.multiSelectModeButton?.addEventListener('click', () => {
      this.selection.toggleMultiSelectMode()
    }, { signal })
    this.elements.editSelectedButton?.addEventListener('click', () => this.selection.editSelection(), { signal })
    this.elements.deleteSelectedButton?.addEventListener('click', () => {
      this.selection.deleteSelection()
      this.focusAddNode()
    }, { signal })
    this.elements.insertSelectedButton?.addEventListener('click', () => {
      this.selection.insertSelectedEdge()
      this.focusAddNode()
    }, { signal })
    this.elements.zoomInButton.addEventListener('click', () => this.canvas.zoomIn(), { signal })
    this.elements.zoomOutButton.addEventListener('click', () => this.canvas.zoomOut(), { signal })
    this.elements.fitGraphButton.addEventListener('click', () => this.canvas.fitToScreen(), { signal })
    this.elements.undoButton?.addEventListener('click', () => this.undo(), { signal })
    this.elements.redoButton?.addEventListener('click', () => this.redo(), { signal })
    this.elements.clearClipboardButton?.addEventListener('click', () => {
      this.clearClipboard()
      this.setStatus('Clipboard cleared.', { transient: true })
    }, { signal })

    this.elements.layoutDirectionSelect.addEventListener('change', () => {
      const value = this.elements.layoutDirectionSelect.value as LayoutDirection
      writeStoredLayoutDirection(value)
      this.canvas.setLayoutDirection(value)
      this.syncLayoutIcons()
      this.setStatus(`Layout: ${value.toLowerCase()}.`, { transient: true })
    }, { signal })
    this.elements.layoutAlgorithmSelect.addEventListener('change', () => {
      const value = this.elements.layoutAlgorithmSelect.value as LayoutAlgorithm
      writeStoredLayoutAlgorithm(value)
      this.canvas.setLayoutAlgorithm(value)
      this.syncLayoutIcons()
      this.setStatus(`Algorithm: ${value}.`, { transient: true })
    }, { signal })

    // Label edits update the model in GraphInteractionController, so capture
    // the pre-edit state here and commit when the label actually changes.
    container.addEventListener('label-edit-start', () => {
      this.pendingLabelSnapshot = this.history.capture()
      this.editingLabel = true
      this.syncSelectionBar()
    }, { signal })
    container.addEventListener('label-edit-end', () => {
      this.editingLabel = false
      this.syncSelectionBar()
      // `label-edit-end` fires synchronously before `label-change`, so clear on
      // the microtask queue to discard cancelled or unchanged edits without
      // clearing a real change before `label-change` commits it.
      queueMicrotask(() => {
        this.pendingLabelSnapshot = undefined
      })
    }, { signal })
    container.addEventListener('label-change', () => {
      const before = this.pendingLabelSnapshot
      this.pendingLabelSnapshot = undefined
      if (before) {
        this.history.commit(`Edit ${this.labels.item} label`, 'Label restored.', before)
      }
    }, { signal })

    if (this.storageKey) {
      window.addEventListener('beforeunload', () => {
        saveStoredGraph(this.storageKey!, this.graph, this.storage)
      }, { signal })
    }

    this.modality.mount()
    this.importExport.mount(signal)
    this.shortcuts.mount(signal)
    this.canvas.mount()
    this.marquee.mount()
    this.selectionBar?.mount()
    this.toolbarOverflow?.mount()

    this.syncAddNodeButton()
    this.syncLayoutIcons()
    this.syncHistoryButtons()
    this.syncEmptyGraphControls()
    this.syncClipboardStatus()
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
    window.clearTimeout(this.handledTouchTapTimer)
    this.handledTouchTapTimer = undefined
    this.handledTouchTap = false
    this.shortcuts.dispose()
    this.importExport.dispose()
    this.unsubscribeModality?.()
    this.unsubscribeModality = undefined
    this.modality.dispose()
    this.unsubscribeHistory?.()
    this.unsubscribeHistory = undefined
    this.unsubscribeClipboard?.()
    this.unsubscribeClipboard = undefined
    this.listenerController?.abort()
    this.toolbarOverflow?.dispose()
    this.selectionBar?.dispose()
    this.root.classList.remove('graph-editor--has-selection-bar')
    this.contextMenu.dispose()
    this.marquee.dispose()
    this.canvas.dispose()
    if (this.renderedShell) {
      this.root.replaceChildren()
      this.root.classList.remove('graph-editor')
    }
  }

  exportJson(): string {
    return this.importExport.exportJson()
  }

  downloadGraph(filename?: string): void {
    this.importExport.downloadGraph(filename)
  }

  importGraphJson(text: string): Promise<GraphImportResult> {
    return this.importExport.importGraphJson(text)
  }

  importGraphFile(file: File): Promise<GraphImportResult> {
    return this.importExport.importGraphFile(file)
  }

  copySelection(): void {
    this.clipboardActions.copyNodes(this.selection.selectedNodeIds)
  }

  cutSelection(): void {
    if (this.clipboardActions.cutNodes(this.selection.selectedNodeIds)) {
      this.focusAddNode()
    }
  }

  paste(options?: { standalone?: boolean; position?: GraphPosition }): Promise<void> {
    return this.clipboardActions.paste(options)
  }

  pasteOnEdge(edgeId: string): Promise<void> {
    return this.clipboardActions.pasteOnEdge(edgeId)
  }

  pasteAfterNode(nodeId: string): Promise<void> {
    return this.clipboardActions.pasteAfterNode(nodeId)
  }

  selectAll(): void {
    if (this.selection.selectAllNodes()) {
      this.setStatus(`Selected all ${this.graph.nodes.length} ${this.labels.items}.`, { transient: true })
    }
  }

  clearClipboard(): void {
    this.clipboard.clear()
  }

  duplicateSelection(): void {
    this.clipboardActions.duplicateNodes(this.selection.selectedNodeIds)
  }

  undo(): void {
    this.applyHistoryStep('undo')
  }

  redo(): void {
    this.applyHistoryStep('redo')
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

  private syncHistoryButtons(): void {
    const canUndo = this.history.canUndo
    const canRedo = this.history.canRedo
    const statusRow = this.elements.actionStatus.closest('.graph-status-row')
    const history = this.root.querySelector<HTMLElement>('[data-graph-role="history"], #graph-history')
    const historyInStatusRow = Boolean(statusRow && history && statusRow.contains(history))
    if (history && historyInStatusRow) {
      history.hidden = !canUndo && !canRedo
    }
    statusRow?.classList.toggle('graph-status-row--has-undo', historyInStatusRow && (canUndo || canRedo))
    if (this.elements.emptyUndoButton) {
      this.elements.emptyUndoButton.hidden = !canUndo
    }

    if (this.elements.undoButton) {
      this.elements.undoButton.disabled = !canUndo
      const shortcut = `${this.modKey}Z`
      const title = canUndo && this.history.undoLabel
        ? `Undo ${this.history.undoLabel.toLowerCase()} (${shortcut})`
        : `Undo (${shortcut})`
      this.elements.undoButton.title = title
      this.elements.undoButton.setAttribute('aria-label', title)
      if (this.history.undoCount > 0) {
        this.elements.undoButton.dataset.badge = String(this.history.undoCount)
      } else {
        delete this.elements.undoButton.dataset.badge
      }
    }
    if (this.elements.redoButton) {
      this.elements.redoButton.disabled = !canRedo
      const shortcut = `${this.modKey}Shift+Z`
      const title = canRedo && this.history.redoLabel
        ? `Redo ${this.history.redoLabel.toLowerCase()} (${shortcut})`
        : `Redo (${shortcut})`
      this.elements.redoButton.title = title
      this.elements.redoButton.setAttribute('aria-label', title)
      if (this.history.redoCount > 0) {
        this.elements.redoButton.dataset.badge = String(this.history.redoCount)
      } else {
        delete this.elements.redoButton.dataset.badge
      }
    }
  }

  private syncLayoutIcons(): void {
    const direction = this.elements.layoutDirectionSelect.value as LayoutDirection
    const algorithm = this.elements.layoutAlgorithmSelect.value as LayoutAlgorithm
    setIconClass(this.elements.layoutDirectionIcon, layoutDirectionIcons[direction] ?? 'bi-arrows-move')
    setIconClass(this.elements.layoutAlgorithmIcon, layoutAlgorithmIcons[algorithm] ?? 'bi-diagram-3')

    const supportsDirection = algorithmSupportsDirection(algorithm)
    this.elements.layoutDirectionSelect.disabled = !supportsDirection
    const directionLabel = this.elements.layoutDirectionSelect.closest('label')
    directionLabel?.classList.toggle('graph-toolbar__control--disabled', !supportsDirection)
    if (directionLabel) {
      directionLabel.title = supportsDirection
        ? 'Layout direction'
        : 'Direction only applies to Layered and Tree layouts'
    }
  }

  private syncEmptyGraphControls(): void {
    const empty = this.graph.nodes.length === 0
    if (empty) {
      this.selection.cancelConnectMode({ silent: true })
      this.selection.cancelMultiSelectMode({ silent: true })
    }
    this.elements.connectModeButton.disabled = empty
    this.elements.connectModeButton.title = empty
      ? `Add a ${this.labels.item} first to connect`
      : this.selection.selectedNodeId ? 'Connect (C)' : `Connect ${this.labels.items} (C)`
    if (this.elements.multiSelectModeButton) {
      this.elements.multiSelectModeButton.disabled = empty
    }
    if (this.elements.exportGraphButton) {
      this.elements.exportGraphButton.disabled = empty
    }
    this.elements.zoomInButton.disabled = empty
    this.elements.zoomOutButton.disabled = empty
    this.elements.fitGraphButton.disabled = empty
  }

  private syncZoomLevel(zoom: number): void {
    const percent = `${Math.round(zoom * 100)}%`
    if (this.elements.zoomLevel) {
      this.elements.zoomLevel.textContent = percent
    }
    this.elements.fitGraphButton.title = `Fit graph (${percent}, F)`
    this.elements.fitGraphButton.setAttribute('aria-label', `Fit graph (${percent})`)
  }

  private toggleAddNodePlacement(): void {
    if (this.selection.selectionType === 'edge') {
      this.selection.insertSelectedEdge()
      this.focusAddNode()
      return
    }
    this.pendingAddNode = !this.pendingAddNode
    if (this.pendingAddNode) {
      this.selection.cancelConnectMode({ silent: true })
      this.selection.cancelMultiSelectMode({ silent: true })
    }
    this.syncAddNodeButton()
    if (this.pendingAddNode) {
      const placingMessage = this.modality.isTouch
        ? `Tap an empty area to place the ${this.labels.item}. Tap Add again to cancel.`
        : `Click an empty area to place the ${this.labels.item}. Press Esc to cancel.`
      this.setStatus(placingMessage)
    } else {
      this.setStatus(`${this.labels.itemCapitalized} placement canceled.`, { transient: true })
    }
  }

  private cancelPendingAddNode(): boolean {
    if (!this.pendingAddNode) {
      return false
    }
    this.pendingAddNode = false
    this.syncAddNodeButton()
    this.setStatus(`${this.labels.itemCapitalized} placement canceled.`, { transient: true })
    return true
  }

  /** Add a node, render it, select it, and prompt for its label. */
  private placeNode(position: GraphPosition): void {
    const before = this.history.capture()
    const node = this.graph.addNode(position)
    this.history.commit(`Add ${this.labels.item}`, `Added ${this.labels.item} removed.`, before)
    this.setStatus(`${this.labels.itemCapitalized} added.`, { transient: true })
    this.canvas.render().then(() => {
      if (this.disposed || !this.graph.getNode(node.id)) {
        return
      }
      this.selection.selectNode(node.id)
      this.canvas.getNodeElement(node.id)?.editLabel()
    }).catch(console.error)
  }

  private syncAddNodeButton(): void {
    const { addNodeButton } = this.elements
    const isEdgeSelected = this.selection.selectionType === 'edge'
    addNodeButton.classList.toggle('active', this.pendingAddNode)
    addNodeButton.setAttribute('aria-pressed', String(this.pendingAddNode))
    if (this.pendingAddNode) {
      addNodeButton.title = this.modality.isTouch
        ? `Cancel adding ${this.labels.item}`
        : `Cancel add ${this.labels.item} (Esc)`
      addNodeButton.setAttribute('aria-label', `Cancel adding ${this.labels.item}`)
    } else if (isEdgeSelected) {
      addNodeButton.title = this.modality.isTouch
        ? `Insert ${this.labels.item} on selected edge`
        : `Insert ${this.labels.item} on selected edge (N)`
      addNodeButton.setAttribute('aria-label', `Insert ${this.labels.item} on selected edge`)
    } else {
      addNodeButton.title = this.modality.isTouch
        ? `Add ${this.labels.item}`
        : `Add ${this.labels.item} (N)`
      addNodeButton.setAttribute('aria-label', `Add ${this.labels.item}`)
    }
    this.syncSelectionBar()
  }

  private showContextMenu(event: MouseEvent): void {
    if (this.longPress.didHandleLongPress || isViewportOverlayPath(event.composedPath())) {
      event.preventDefault()
      return
    }
    event.preventDefault()
    this.showContextMenuAt(event.composedPath(), event.clientX, event.clientY)
  }

  private showContextMenuAt(path: EventTarget[], x: number, y: number): void {
    const edge = edgeFromPath(path)
    const node = nodeFromPathOrPoint(path, this.elements.container, x, y)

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
      this.contextMenu.show(
        buildCanvasMenuItems({
          position,
          labels: this.labels,
          clipboardTarget: this.clipboard.hasContent ? this.clipboardTarget() : undefined,
          canSelectAll: this.graph.nodes.length > 0,
          shortcutHint: (key, withMod) => this.shortcutHint(key, withMod),
        }),
        x,
        y,
        this.elements.addNodeButton,
        this.contextMenuOptions(),
      )
    }
  }

  private showNodeContextMenu(node: HTMLElementTagNameMap['graph-node'], x: number, y: number): void {
    const bounds = node.getBoundingClientRect()
    const menuX = x || bounds.left
    const menuY = y || bounds.bottom
    const isMultiSelected = this.selection.isNodeSelected(node.id) && this.selection.selectedNodeIds.length > 1
    if (!isMultiSelected) {
      this.selection.selectNode(node.id)
    }
    this.contextMenu.show(
      buildNodeMenuItems({
        nodeId: node.id,
        selectedCount: this.selection.selectedNodeIds.length,
        isMultiSelected,
        labels: this.labels,
        clipboardTarget: this.clipboard.hasContent ? this.clipboardTarget() : undefined,
        shortcutHint: (key, withMod) => this.shortcutHint(key, withMod),
      }),
      menuX,
      menuY,
      node,
      this.contextMenuOptions(),
    )
  }

  private showEdgeContextMenu(edge: SVGPathElement, x: number, y: number): void {
    const edgeId = edge.dataset.edgeId
    if (!edgeId) {
      return
    }
    this.selection.selectEdge(edgeId)
    const bounds = edge.getBoundingClientRect()
    this.contextMenu.show(
      buildEdgeMenuItems({
        edgeId,
        labels: this.labels,
        clipboardTarget: this.clipboard.hasContent ? this.clipboardTarget() : undefined,
        shortcutHint: (key, withMod) => this.shortcutHint(key, withMod),
      }),
      x || bounds.left,
      y || bounds.bottom,
      edge,
      this.contextMenuOptions(),
    )
  }

  private handleContextAction(action: GraphEditorMenuAction): void {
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
      case 'insert-node':
        this.selection.insertEdgeById(action.edgeId)
        this.focusAddNode()
        break
      case 'add-node':
        this.placeNode(action.position)
        break
      case 'select-all':
        this.selectAll()
        break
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
        void this.paste({ standalone: true, position: action.position })
        break
      case 'paste-on-edge':
        void this.pasteOnEdge(action.edgeId)
        break
      case 'paste-after-node':
        void this.pasteAfterNode(action.nodeId)
        break
    }
  }

  private handleTouchTap(event: PointerEvent): void {
    // `touch-action: none` allows browsers to synthesize a follow-up `click`
    // after `pointerup:touch`; flag it so `viewport`'s click listener skips
    // running `handleCanvasClick` twice while letting `click` still bubble to
    // `#graph-canvas` for `GraphNodeDetailsPopover`.
    this.handledTouchTap = true
    window.clearTimeout(this.handledTouchTapTimer)
    this.handledTouchTapTimer = window.setTimeout(() => {
      this.handledTouchTap = false
      this.handledTouchTapTimer = undefined
    }, 400)
    this.handleCanvasClick(event)
  }

  private handleCanvasClick(event: MouseEvent): void {
    const path = event.composedPath()
    if (isInteractivePath(path) || isViewportOverlayPath(path)) {
      return
    }
    const node = nodeFromPathOrPoint(path, this.elements.container, event.clientX, event.clientY)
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
      this.cancelPendingAddNode()
    }
    this.selection.handleCanvasClick(event, node, edge)
  }

  private applyHistoryStep(direction: 'undo' | 'redo'): void {
    this.pendingLabelSnapshot = undefined
    this.editingLabel = false
    const beforeSignatures = new Map(
      this.graph.nodes.map((node) => [node.id, `${node.label}|${node.position?.x},${node.position?.y}`]),
    )
    const activeElement = typeof document !== 'undefined' ? document.activeElement : null
    const triggerButton = direction === 'undo' ? this.elements.undoButton : this.elements.redoButton
    const siblingButton = direction === 'undo' ? this.elements.redoButton : this.elements.undoButton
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

  setStatus(message: string, options: { transient?: boolean } = {}): void {
    this.elements.actionStatus.textContent = message
    window.clearTimeout(this.statusTimer)
    this.statusTimer = undefined
    const transient = options.transient || message.startsWith('Zoom ')
    // Transient feedback clears after a short delay so it does not linger and
    // mask the latest action status. Only clear if the message is still current.
    if (transient && message) {
      this.statusTimer = window.setTimeout(() => {
        this.statusTimer = undefined
        if (this.elements.actionStatus.textContent === message) {
          this.elements.actionStatus.textContent = ''
        }
      }, message.startsWith('Zoom ') ? zoomStatusDurationMs : actionStatusDurationMs)
    }
  }

  private setSelectionStatus(message: string): void {
    if (this.elements.selectionStatus) {
      this.elements.selectionStatus.textContent = message
    }
  }

  private syncClipboardStatus(): void {
    const { clipboardStatus, clipboardLabel } = this.elements
    if (!clipboardStatus) {
      return
    }
    const summary = this.clipboard.summary
    if (!summary) {
      clipboardStatus.hidden = true
      clipboardStatus.classList.remove('graph-clipboard-status--cut')
      if (clipboardLabel) {
        clipboardLabel.textContent = ''
      }
      return
    }
    clipboardStatus.hidden = false
    clipboardStatus.classList.toggle('graph-clipboard-status--cut', summary.kind === 'cut')
    if (clipboardLabel) {
      clipboardLabel.textContent = formatClipboardStatus(summary, this.labels)
    }
  }

  private clipboardTarget(): string {
    return formatClipboardTarget(this.clipboard.summary, this.labels)
  }

  private shortcutHint(key: string, withMod = true): string | undefined {
    if (!this.modality.hasKeyboard) {
      return undefined
    }
    return withMod ? `${this.modKey}${key}` : key
  }

  private contextMenuOptions(): { touchMode: boolean; bottomInset: number } {
    return {
      touchMode: this.modality.isTouch,
      bottomInset: this.getDockedSelectionBarHeight(),
    }
  }

  private getDockedSelectionBarHeight(): number {
    const bar = this.elements.selectionBarElement
    if (!bar || bar.hidden) {
      return 0
    }
    const style = window.getComputedStyle(bar)
    if (style.display === 'none' || style.position === 'absolute' || style.position === 'fixed') {
      return 0
    }
    return Math.round(bar.getBoundingClientRect().height)
  }

  private openSelectedNodeDetails(): void {
    const nodeId = this.selection.selectedNodeId
    if (!nodeId) {
      this.setStatus(`Select a single ${this.labels.item} to inspect details.`, { transient: true })
      return
    }
    this.canvas.openNodeDetails(nodeId)
  }

  private canInspectSelectedNode(): boolean {
    if (!this.enableNodeDetailsPopover) {
      return false
    }
    const nodeId = this.selection.selectedNodeId
    if (!nodeId) {
      return false
    }
    if (this.hasNodeDetailsProvider) {
      return true
    }
    return Boolean(this.canvas.getNodeElement(nodeId)?.classList.contains('graph-node-label-truncated'))
  }

  private focusAddNode(): void {
    this.elements.addNodeButton.focus()
  }

  private syncSelectionBar(): void {
    this.selectionBar?.update({
      selectionType: this.selection.selectionType,
      selectedNodeCount: this.selection.selectedNodeIds.length,
      isConnectMode: this.selection.isConnectMode,
      canInspectDetails: this.canInspectSelectedNode(),
      hasClipboard: this.clipboard.hasContent,
      clipboardKind: this.clipboard.kind,
      clipboardSummary: this.clipboard.hasContent ? this.clipboardTarget() : undefined,
      editingLabel: this.editingLabel,
    })
  }

  private handleSelectionBarAction(action: SelectionBarAction): void {
    switch (action) {
      case 'edit':
        this.selection.editSelection()
        break
      case 'connect':
        this.selection.toggleConnectMode()
        break
      case 'details':
        this.openSelectedNodeDetails()
        break
      case 'copy':
        this.copySelection()
        break
      case 'cut':
        this.clipboardActions.cutNodes(this.selection.selectedNodeIds)
        break
      case 'duplicate':
        this.duplicateSelection()
        break
      case 'paste':
        void this.paste()
        break
      case 'clear-clipboard':
        this.clearClipboard()
        this.setStatus('Clipboard cleared.', { transient: true })
        break
      case 'insert':
        this.selection.insertSelectedEdge()
        break
      case 'delete':
        this.selection.deleteSelection()
        break
    }
  }
}
