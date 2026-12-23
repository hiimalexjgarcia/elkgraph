export function queryEditorElement<T extends Element>(
  root: ParentNode,
  role: string,
  legacyId: string,
): T | null {
  return root.querySelector<T>(`[data-graph-role="${role}"], #${legacyId}`)
}

export function requireEditorElement<T extends Element>(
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

export interface EditorElements {
  toolbar: HTMLElement | null
  toolbarOverflowToggle: HTMLButtonElement | null
  toolbarOverflowMenu: HTMLElement | null
  container: HTMLDivElement
  viewport: HTMLDivElement
  surface: HTMLDivElement
  addNodeButton: HTMLButtonElement
  multiSelectModeButton: HTMLButtonElement | null
  exportGraphButton: HTMLButtonElement | null
  importGraphButton: HTMLButtonElement | null
  showGraphButton: HTMLButtonElement | null
  toggleShortcutsButton: HTMLButtonElement | null
  closeShortcutsButton: HTMLButtonElement | null
  shortcutsPanel: HTMLElement | null
  layoutDirectionSelect: HTMLSelectElement
  layoutAlgorithmSelect: HTMLSelectElement
  layoutDirectionIcon: HTMLElement | null
  layoutAlgorithmIcon: HTMLElement | null
  connectModeButton: HTMLButtonElement
  editSelectedButton: HTMLButtonElement | null
  deleteSelectedButton: HTMLButtonElement | null
  insertSelectedButton: HTMLButtonElement | null
  zoomInButton: HTMLButtonElement
  zoomOutButton: HTMLButtonElement
  fitGraphButton: HTMLButtonElement
  zoomLevel: HTMLElement | null
  actionStatus: HTMLSpanElement
  clipboardStatus: HTMLElement | null
  clipboardLabel: HTMLElement | null
  clearClipboardButton: HTMLButtonElement | null
  selectionStatus: HTMLSpanElement | null
  undoButton: HTMLButtonElement | null
  redoButton: HTMLButtonElement | null
  emptyAddButton: HTMLButtonElement | null
  emptyImportButton: HTMLButtonElement | null
  emptyUndoButton: HTMLButtonElement | null
  importGraphInput: HTMLInputElement | null
  graphDump: HTMLElement | null
  graphModalElement: HTMLElement | null
  copyGraphJsonButton: HTMLButtonElement | null
  downloadGraphJsonButton: HTMLButtonElement | null
  importGraphFileButton: HTMLButtonElement | null
  importGraphJsonButton: HTMLButtonElement | null
  graphImportError: HTMLElement | null
  selectionBarElement: HTMLElement | null
}

/** Resolve all required and optional DOM elements inside a `GraphEditor` root. */
export function resolveEditorElements(root: HTMLElement): EditorElements {
  const clipboardStatus = queryEditorElement<HTMLElement>(root, 'clipboard-status', 'graph-clipboard-status')
  return {
    toolbar: root.querySelector<HTMLElement>('.graph-toolbar'),
    toolbarOverflowToggle: queryEditorElement(root, 'toolbar-overflow-toggle', 'toolbar-overflow-toggle'),
    toolbarOverflowMenu: queryEditorElement(root, 'toolbar-overflow-menu', 'toolbar-overflow-menu'),
    container: requireEditorElement(root, 'canvas', 'graph-canvas'),
    viewport: requireEditorElement(root, 'viewport', 'graph-viewport'),
    surface: requireEditorElement(root, 'surface', 'graph-surface'),
    addNodeButton: requireEditorElement(root, 'add-node', 'add-node'),
    multiSelectModeButton: queryEditorElement(root, 'multi-select-mode', 'multi-select-mode'),
    exportGraphButton: queryEditorElement(root, 'export-graph', 'export-graph'),
    importGraphButton: queryEditorElement(root, 'import-graph', 'import-graph'),
    showGraphButton: queryEditorElement(root, 'show-graph', 'show-graph'),
    toggleShortcutsButton: queryEditorElement(root, 'toggle-shortcuts', 'toggle-shortcuts'),
    closeShortcutsButton: queryEditorElement(root, 'close-shortcuts', 'close-shortcuts'),
    shortcutsPanel: queryEditorElement(root, 'shortcuts', 'graph-shortcuts'),
    layoutDirectionSelect: requireEditorElement(root, 'layout-direction', 'layout-direction'),
    layoutAlgorithmSelect: requireEditorElement(root, 'layout-algorithm', 'layout-algorithm'),
    layoutDirectionIcon: queryEditorElement(root, 'layout-direction-icon', 'layout-direction-icon'),
    layoutAlgorithmIcon: queryEditorElement(root, 'layout-algorithm-icon', 'layout-algorithm-icon'),
    connectModeButton: requireEditorElement(root, 'connect-mode', 'connect-mode'),
    editSelectedButton: queryEditorElement(root, 'edit-selected', 'edit-selected'),
    deleteSelectedButton: queryEditorElement(root, 'delete-selected', 'delete-selected'),
    insertSelectedButton: queryEditorElement(root, 'insert-selected', 'insert-node-selected'),
    zoomInButton: requireEditorElement(root, 'zoom-in', 'zoom-in'),
    zoomOutButton: requireEditorElement(root, 'zoom-out', 'zoom-out'),
    fitGraphButton: requireEditorElement(root, 'fit-graph', 'fit-graph'),
    zoomLevel: queryEditorElement(root, 'zoom-level', 'zoom-level'),
    actionStatus: requireEditorElement(root, 'action-status', 'graph-action-status'),
    clipboardStatus,
    clipboardLabel: clipboardStatus?.querySelector<HTMLElement>('[data-graph-role="clipboard-label"]') ?? null,
    clearClipboardButton: queryEditorElement(root, 'clear-clipboard', 'clear-clipboard'),
    selectionStatus: queryEditorElement(root, 'selection-status', 'graph-selection-status'),
    undoButton: queryEditorElement(root, 'undo', 'undo-last'),
    redoButton: queryEditorElement(root, 'redo', 'redo-last'),
    emptyAddButton: queryEditorElement(root, 'empty-add-node', 'empty-add-node'),
    emptyImportButton: queryEditorElement(root, 'empty-import-graph', 'empty-import-graph'),
    emptyUndoButton: queryEditorElement(root, 'empty-undo', 'empty-undo'),
    importGraphInput: queryEditorElement(root, 'import-input', 'import-graph-input'),
    graphDump: queryEditorElement(root, 'graph-dump', 'graph-dump'),
    graphModalElement: queryEditorElement(root, 'modal', 'graph-modal'),
    copyGraphJsonButton: queryEditorElement(root, 'copy-json', 'copy-graph-json'),
    downloadGraphJsonButton: queryEditorElement(root, 'download-json', 'download-graph-json'),
    importGraphFileButton: queryEditorElement(root, 'import-file', 'import-graph-file'),
    importGraphJsonButton: queryEditorElement(root, 'import-json', 'import-graph-json'),
    graphImportError: queryEditorElement(root, 'import-error', 'graph-import-error'),
    selectionBarElement: queryEditorElement(root, 'selection-bar', 'graph-selection-bar'),
  }
}
