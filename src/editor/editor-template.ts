import { capitalize, type GraphEditorLabels } from './editor-labels'

export type { GraphEditorLabels }

export interface GraphEditorTemplateOptions {
  labels?: GraphEditorLabels
  includeSelectionBar?: boolean
  includeShortcutsPanel?: boolean
  includeEmptyState?: boolean
  includeImportExport?: boolean
  /** Prefix prepended to element IDs and matching `for`/`href`/`aria-*` attributes. */
  idPrefix?: string
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * Generate the full HTML markup expected by `GraphEditor`. Every interactive
 * element carries both a `data-graph-role` attribute and a standard ID
 * (optionally prefixed via `idPrefix`).
 */
export function createGraphEditorMarkup(options: GraphEditorTemplateOptions = {}): string {
  const rawItem = options.labels?.item?.trim() || 'node'
  const rawItems = options.labels?.items?.trim() || `${rawItem}s`
  const rawGraphName = options.labels?.graphName?.trim() || 'Graph'
  const rawPrefix = options.idPrefix ?? ''

  const item = escapeHtml(rawItem)
  const items = escapeHtml(rawItems)
  const itemTitle = escapeHtml(capitalize(rawItem))
  const graphName = escapeHtml(rawGraphName)
  const graphLower = escapeHtml(rawGraphName.toLowerCase())
  const emptyMessage = escapeHtml(options.labels?.emptyMessage?.trim() || `No ${rawItems} yet.`)
  const shortcutsTip = options.labels?.shortcutsTip?.trim()
    ? `${escapeHtml(options.labels.shortcutsTip.trim())} `
    : ''
  const id = (base: string): string => `${escapeHtml(rawPrefix)}${base}`

  const includeSelectionBar = options.includeSelectionBar !== false
  const includeShortcutsPanel = options.includeShortcutsPanel !== false
  const includeEmptyState = options.includeEmptyState !== false
  const includeImportExport = options.includeImportExport !== false

  const importExportToolbar = includeImportExport
    ? `
        <div class="btn-group" role="group" aria-label="Export and import ${graphLower}">
          <button id="${id('export-graph')}" data-graph-role="export-graph" class="btn btn-sm btn-outline-secondary" type="button" aria-label="Export ${graphLower}" title="Export ${graphLower} JSON">
            <i class="bi bi-download" aria-hidden="true"></i>
          </button>
          <button id="${id('import-graph')}" data-graph-role="import-graph" class="btn btn-sm btn-outline-secondary" type="button" aria-label="Import ${graphLower}" title="Import ${graphLower} JSON">
            <i class="bi bi-upload" aria-hidden="true"></i>
          </button>
        </div>
        <button id="${id('show-graph')}" data-graph-role="show-graph" class="btn btn-sm btn-outline-secondary" type="button" aria-label="${graphName} JSON" aria-keyshortcuts="G" title="View, export, or import ${graphLower} JSON (G)">
          <i class="bi bi-braces" aria-hidden="true"></i>
        </button>`
    : ''

  const shortcutsToggleButton = includeShortcutsPanel
    ? `
        <button id="${id('toggle-shortcuts')}" data-graph-role="toggle-shortcuts" class="btn btn-sm btn-outline-secondary" type="button" aria-label="Shortcuts" aria-keyshortcuts="?" aria-expanded="false" aria-controls="${id('graph-shortcuts')}" title="Shortcuts (?)">
          <i class="bi bi-keyboard" aria-hidden="true"></i>
        </button>`
    : ''

  const utilityControls = `${importExportToolbar}${shortcutsToggleButton}`
  const utilityToolbarSection = utilityControls
    ? `
        <span class="graph-toolbar__divider" aria-hidden="true"></span>${utilityControls}`
    : ''

  const shortcutsJsonEntry = includeImportExport
    ? `
          <li><kbd>G</kbd> Export / import ${graphLower} JSON</li>`
    : ''

  const shortcutsPanel = includeShortcutsPanel
    ? `
      <div id="${id('graph-shortcuts')}" data-graph-role="shortcuts" class="graph-shortcuts" role="dialog" aria-label="Shortcuts" hidden>
        <div class="graph-shortcuts__header">
          <span class="graph-shortcuts__title">Shortcuts</span>
          <button id="${id('close-shortcuts')}" data-graph-role="close-shortcuts" type="button" class="btn-close btn-close-sm" aria-label="Close shortcuts"></button>
        </div>
        <ul class="graph-shortcuts__list">
          <li><kbd>N</kbd> Add ${item} (or insert on selected edge)</li>
          <li><kbd>Delete</kbd> Delete selection</li>
          <li><kbd>E</kbd> Edit selected ${item}</li>
          <li><kbd>I</kbd> Inspect selected ${item} details</li>
          <li><kbd>C</kbd> Connect mode</li>
          <li><kbd>F</kbd> Fit graph</li>
          <li><kbd>+</kbd> / <kbd>-</kbd> Zoom in / out</li>${shortcutsJsonEntry}
          <li><kbd>Ctrl/Cmd+C</kbd> Copy selected ${item}</li>
          <li><kbd>Ctrl/Cmd+X</kbd> Cut selected ${item}</li>
          <li><kbd>Ctrl/Cmd+V</kbd> Paste (or onto selected edge)</li>
          <li><kbd>Ctrl/Cmd+D</kbd> Duplicate selected ${item}</li>
          <li><kbd>Ctrl/Cmd+A</kbd> Select all ${items}</li>
          <li><kbd>Shift+Click</kbd> / <kbd>Shift+Drag</kbd> Multi-select ${items}</li>
          <li><kbd>Ctrl/Cmd+Z</kbd> Undo</li>
          <li><kbd>Ctrl/Cmd+Shift+Z</kbd> Redo</li>
          <li><kbd>Esc</kbd> Clear selection / cancel</li>
          <li><kbd>?</kbd> Toggle this help</li>
        </ul>
        <p class="graph-shortcuts__hint small text-secondary mb-0 mt-2">Tip: ${shortcutsTip}<span class="hint-pointer">Right-click</span><span class="hint-touch">Long-press</span> a ${item} or edge for more actions.</p>
        <div class="graph-shortcuts__touch">
          <p class="graph-shortcuts__subtitle small text-secondary mb-1 mt-2">Touch</p>
          <ul class="graph-shortcuts__list">
            <li><kbd>Tap</kbd> Select a ${item} or edge to open the selection bar</li>
            <li><kbd>Multi-select</kbd> Use the toolbar toggle to select multiple ${items}</li>
            <li><kbd>Long-press</kbd> ${itemTitle} and edge actions</li>
            <li><kbd>Drag</kbd> Pan the canvas</li>
            <li><kbd>Pinch</kbd> Zoom</li>
          </ul>
        </div>
      </div>`
    : ''

  const emptyImportButton = includeImportExport
    ? `
            <button id="${id('empty-import-graph')}" data-graph-role="empty-import-graph" type="button" class="btn btn-outline-secondary btn-sm">
              <i class="bi bi-upload" aria-hidden="true"></i>
              Import JSON
            </button>`
    : ''

  const emptyState = includeEmptyState
    ? `
        <div class="graph-empty-state" id="${id('graph-empty-state')}" data-graph-role="empty-state">
          <p class="mb-3">${emptyMessage}</p>
          <div class="d-flex flex-wrap justify-content-center gap-2">
            <button id="${id('empty-add-node')}" data-graph-role="empty-add-node" type="button" class="btn btn-primary btn-sm">
              <i class="bi bi-plus-lg" aria-hidden="true"></i>
              Add your first ${item}
            </button>${emptyImportButton}
            <button id="${id('empty-undo')}" data-graph-role="empty-undo" type="button" class="btn btn-outline-secondary btn-sm" hidden>
              <i class="bi bi-arrow-counterclockwise" aria-hidden="true"></i>
              Undo
            </button>
          </div>
        </div>`
    : ''

  const selectionBar = includeSelectionBar
    ? `
      <div id="${id('graph-selection-bar')}" data-graph-role="selection-bar" class="graph-selection-bar" role="toolbar" aria-label="Selection and clipboard actions" hidden>
        <button type="button" class="btn btn-sm btn-outline-secondary" data-selection-action="edit" aria-label="Edit selected ${item}" title="Edit selected ${item} (E)">
          <i class="bi bi-pencil" aria-hidden="true"></i>
          <span>Edit</span>
        </button>
        <button type="button" class="btn btn-sm btn-outline-primary" data-selection-action="connect" aria-label="Connect ${item}" aria-pressed="false" title="Connect from selected ${item} (C)">
          <i class="bi bi-link-45deg" aria-hidden="true"></i>
          <span>Connect</span>
        </button>
        <button type="button" class="btn btn-sm btn-outline-secondary" data-selection-action="details" aria-label="Inspect ${item} details" title="${itemTitle} details (I)">
          <i class="bi bi-info-circle" aria-hidden="true"></i>
          <span>Details</span>
        </button>
        <button type="button" class="btn btn-sm btn-outline-secondary" data-selection-action="insert" aria-label="Insert ${item} on connection" title="Insert ${item} on connection">
          <i class="bi bi-diagram-2" aria-hidden="true"></i>
          <span>Insert</span>
        </button>
        <button type="button" class="btn btn-sm btn-outline-secondary" data-selection-action="copy" aria-label="Copy selected ${item}" title="Copy selected ${item}">
          <i class="bi bi-copy" aria-hidden="true"></i>
          <span>Copy</span>
        </button>
        <button type="button" class="btn btn-sm btn-outline-secondary" data-selection-action="cut" aria-label="Cut selected ${item}" title="Cut selected ${item}">
          <i class="bi bi-scissors" aria-hidden="true"></i>
          <span>Cut</span>
        </button>
        <button type="button" class="btn btn-sm btn-outline-secondary" data-selection-action="duplicate" aria-label="Duplicate selected ${item}" title="Duplicate selected ${item}">
          <i class="bi bi-files" aria-hidden="true"></i>
          <span>Duplicate</span>
        </button>
        <button type="button" class="btn btn-sm btn-outline-secondary" data-selection-action="paste" aria-label="Paste ${item}" title="Paste ${item}">
          <i class="bi bi-clipboard" aria-hidden="true"></i>
          <span>Paste</span>
        </button>
        <button type="button" class="btn btn-sm btn-outline-secondary" data-selection-action="clear-clipboard" aria-label="Clear clipboard" title="Clear clipboard">
          <i class="bi bi-x-lg" aria-hidden="true"></i>
          <span>Clear</span>
        </button>
        <button type="button" class="btn btn-sm btn-outline-danger" data-selection-action="delete" aria-label="Delete selection" title="Delete selection (Delete)">
          <i class="bi bi-trash" aria-hidden="true"></i>
          <span>Delete</span>
        </button>
      </div>`
    : ''

  const inlineSelectionControls = includeSelectionBar
    ? ''
    : `
        <button id="${id('edit-selected')}" data-graph-role="edit-selected" data-toolbar-priority="primary" class="btn btn-sm btn-outline-secondary" type="button" aria-label="Edit selected ${item}" aria-keyshortcuts="E" title="Edit selected ${item} (E)" disabled>
          <i class="bi bi-pencil" aria-hidden="true"></i>
        </button>
        <button id="${id('delete-selected')}" data-graph-role="delete-selected" data-toolbar-priority="primary" class="btn btn-sm btn-outline-danger" type="button" aria-label="Delete selected ${item}" aria-keyshortcuts="Delete" title="Delete selected ${item} (Delete)" disabled>
          <i class="bi bi-trash" aria-hidden="true"></i>
        </button>`

  const importExportModal = includeImportExport
    ? `
      <input id="${id('import-graph-input')}" data-graph-role="import-input" type="file" accept=".json,application/json" hidden />
      <div
        id="${id('graph-modal')}"
        data-graph-role="modal"
        class="modal fade graph-modal"
        tabindex="-1"
        aria-labelledby="${id('graph-modal-title')}"
        aria-hidden="true"
      >
        <div class="modal-dialog modal-dialog-scrollable modal-lg">
          <div class="modal-content">
            <div class="modal-header">
              <h2 id="${id('graph-modal-title')}" class="modal-title fs-5">${graphName} JSON</h2>
              <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
            </div>
            <div class="modal-body">
              <p class="small text-secondary mb-2">View, export, or paste ${graphLower} JSON to import.</p>
              <label for="${id('graph-dump')}" class="visually-hidden">${graphName} JSON</label>
              <textarea id="${id('graph-dump')}" data-graph-role="graph-dump" class="form-control font-monospace graph-json-editor" rows="14" spellcheck="false"></textarea>
              <div id="${id('graph-import-error')}" data-graph-role="import-error" class="alert alert-danger py-2 px-3 small mt-2 mb-0" role="alert" hidden></div>
            </div>
            <div class="modal-footer flex-wrap gap-2">
              <div class="d-flex flex-wrap gap-2 me-auto">
                <button id="${id('copy-graph-json')}" data-graph-role="copy-json" type="button" class="btn btn-sm btn-outline-secondary">Copy JSON</button>
                <button id="${id('download-graph-json')}" data-graph-role="download-json" type="button" class="btn btn-sm btn-outline-secondary">
                  <i class="bi bi-download" aria-hidden="true"></i>
                  Download JSON
                </button>
                <button id="${id('import-graph-file')}" data-graph-role="import-file" type="button" class="btn btn-sm btn-outline-secondary">
                  <i class="bi bi-upload" aria-hidden="true"></i>
                  Import file
                </button>
              </div>
              <button id="${id('import-graph-json')}" data-graph-role="import-json" type="button" class="btn btn-sm btn-primary">Import JSON</button>
              <button type="button" class="btn btn-sm btn-secondary" data-bs-dismiss="modal">Close</button>
            </div>
          </div>
        </div>
      </div>`
    : ''

  return `
      <a href="#${id('graph-viewport')}" class="visually-hidden-focusable">Skip to ${graphLower}</a>
      <div class="d-flex flex-wrap align-items-center m-3 graph-toolbar" role="toolbar" aria-label="${graphName} controls">
        <button id="${id('add-node')}" data-graph-role="add-node" data-toolbar-priority="primary" class="btn btn-sm btn-primary graph-add-node" type="button" aria-label="Add ${item}" aria-keyshortcuts="N" title="Add ${item} (N)">
          <i class="bi bi-plus-lg" aria-hidden="true"></i>
        </button>
        <button id="${id('connect-mode')}" data-graph-role="connect-mode" data-toolbar-priority="primary" class="btn btn-sm btn-outline-primary" type="button" aria-pressed="false" aria-label="Connect ${items}" aria-keyshortcuts="C" title="Connect ${items} (C)">
          <i class="bi bi-link-45deg" aria-hidden="true"></i>
        </button>
        <button id="${id('multi-select-mode')}" data-graph-role="multi-select-mode" data-toolbar-priority="primary" class="btn btn-sm btn-outline-secondary" type="button" aria-pressed="false" aria-label="Multi-select ${items}" title="Multi-select ${items}">
          <i class="bi bi-check2-square" aria-hidden="true"></i>
        </button>${inlineSelectionControls}
        <span class="graph-toolbar__divider" data-toolbar-priority="primary" aria-hidden="true"></span>
        <div id="${id('graph-history')}" data-graph-role="history" data-toolbar-priority="primary" class="btn-group graph-history" role="group" aria-label="Undo and redo">
          <button id="${id('undo-last')}" data-graph-role="undo" type="button" class="btn btn-sm btn-outline-secondary graph-undo" aria-label="Undo" aria-keyshortcuts="Control+Z Meta+Z" title="Undo (Ctrl+Z)" disabled>
            <i class="bi bi-arrow-counterclockwise" aria-hidden="true"></i>
          </button>
          <button id="${id('redo-last')}" data-graph-role="redo" type="button" class="btn btn-sm btn-outline-secondary graph-undo" aria-label="Redo" aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z" title="Redo (Ctrl+Shift+Z)" disabled>
            <i class="bi bi-arrow-clockwise" aria-hidden="true"></i>
          </button>
        </div>
        <span class="graph-toolbar__divider graph-toolbar__divider--history" aria-hidden="true"></span>

        <label class="d-inline-flex align-items-center gap-2 small text-secondary" for="${id('layout-direction')}" title="Layout direction">
          <i id="${id('layout-direction-icon')}" data-graph-role="layout-direction-icon" class="bi bi-arrow-down" aria-hidden="true"></i>
          <select id="${id('layout-direction')}" data-graph-role="layout-direction" class="form-select form-select-sm" aria-label="Layout direction" style="width: auto;">
            <option value="DOWN" selected>Down</option>
            <option value="RIGHT">Right</option>
            <option value="UP">Up</option>
            <option value="LEFT">Left</option>
          </select>
        </label>
        <label class="d-inline-flex align-items-center gap-2 small text-secondary" for="${id('layout-algorithm')}" title="Layout algorithm">
          <i id="${id('layout-algorithm-icon')}" data-graph-role="layout-algorithm-icon" class="bi bi-layers" aria-hidden="true"></i>
          <select id="${id('layout-algorithm')}" data-graph-role="layout-algorithm" class="form-select form-select-sm" aria-label="Layout algorithm" style="width: auto;">
            <option value="layered" selected>Layered</option>
            <option value="stress">Stress</option>
            <option value="force">Force</option>
            <option value="radial">Radial</option>
            <option value="mrtree">Tree</option>
            <option value="box">Box</option>
          </select>
        </label>${utilityToolbarSection}
        <button id="${id('toolbar-overflow-toggle')}" data-graph-role="toolbar-overflow-toggle" class="btn btn-sm btn-outline-secondary graph-toolbar__overflow-toggle" type="button" aria-label="More controls" aria-haspopup="true" aria-expanded="false" aria-controls="${id('toolbar-overflow-menu')}" title="More controls" hidden>
          <i class="bi bi-three-dots" aria-hidden="true"></i>
        </button>
      </div>
      <div id="${id('toolbar-overflow-menu')}" data-graph-role="toolbar-overflow-menu" class="dropdown-menu graph-toolbar__overflow-menu" role="group" aria-label="More controls" hidden></div>
      <div class="graph-status-row">
        <span id="${id('graph-action-status')}" data-graph-role="action-status" class="small text-secondary graph-action-status" role="status" aria-live="polite"></span>
        <span id="${id('graph-clipboard-status')}" data-graph-role="clipboard-status" class="graph-clipboard-status" hidden>
          <i class="bi bi-clipboard" aria-hidden="true"></i>
          <span data-graph-role="clipboard-label" class="graph-clipboard-status__label"></span>
          <button id="${id('clear-clipboard')}" data-graph-role="clear-clipboard" type="button" class="btn-close graph-clipboard-status__clear" aria-label="Clear clipboard" title="Clear clipboard"></button>
        </span>
        <span id="${id('graph-selection-status')}" data-graph-role="selection-status" class="small text-secondary ms-2 graph-selection-status" aria-live="polite"></span>
      </div>
      <div class="graph-workspace">
        <div id="${id('graph-viewport')}" data-graph-role="viewport" class="graph-viewport" role="region" aria-label="${graphName} workspace">${emptyState}
          <div id="${id('graph-surface')}" data-graph-role="surface" class="graph-surface">
            <div id="${id('graph-canvas')}" data-graph-role="canvas" class="graph-canvas"></div>
          </div>
          <div class="graph-zoom-hud" data-graph-role="zoom-hud" role="group" aria-label="${graphName} zoom">
            <button id="${id('zoom-out')}" data-graph-role="zoom-out" class="btn btn-sm btn-outline-secondary" type="button" aria-label="Zoom out" aria-keyshortcuts="-" title="Zoom out (-)">
              <i class="bi bi-dash-lg" aria-hidden="true"></i>
            </button>
            <button id="${id('fit-graph')}" data-graph-role="fit-graph" class="btn btn-sm btn-outline-secondary graph-zoom-hud__fit" type="button" aria-label="Fit graph" aria-keyshortcuts="F" title="Fit graph (F)">
              <i class="bi bi-arrows-fullscreen" aria-hidden="true"></i>
              <span id="${id('zoom-level')}" data-graph-role="zoom-level" class="graph-zoom-hud__level" aria-hidden="true">100%</span>
            </button>
            <button id="${id('zoom-in')}" data-graph-role="zoom-in" class="btn btn-sm btn-outline-secondary" type="button" aria-label="Zoom in" aria-keyshortcuts="+" title="Zoom in (+)">
              <i class="bi bi-plus-lg" aria-hidden="true"></i>
            </button>
          </div>${shortcutsPanel}
        </div>${selectionBar}
      </div>${importExportModal}
  `.trim()
}

/** Populate `root` with the standard `GraphEditor` DOM shell. */
export function renderGraphEditorShell(
  root: HTMLElement,
  options: GraphEditorTemplateOptions = {},
): void {
  const graphName = options.labels?.graphName?.trim() || 'Graph'
  root.classList.add('graph-editor')
  if (!root.hasAttribute('role')) {
    root.setAttribute('role', 'application')
  }
  if (!root.hasAttribute('aria-label')) {
    root.setAttribute('aria-label', `${graphName} workspace`)
  }
  root.innerHTML = createGraphEditorMarkup(options)
}
