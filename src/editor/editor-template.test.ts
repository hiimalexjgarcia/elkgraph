import { describe, expect, it } from 'vitest'
import { createGraphEditorMarkup } from './editor-template'

describe('createGraphEditorMarkup', () => {
  it('generates generic node-oriented markup without task wording by default', () => {
    const html = createGraphEditorMarkup()

    expect(html.toLowerCase()).not.toContain('task')
    expect(html).toContain('aria-label="Add node"')
    expect(html).toContain('No nodes yet.')
    expect(html).toContain('Add your first node')
    expect(html).toContain('id="graph-canvas"')
    expect(html).toContain('data-graph-role="canvas"')
    expect(html).toContain('id="graph-viewport"')
    expect(html).toContain('id="graph-surface"')
    expect(html).toContain('class="graph-workspace"')
    expect(html).toContain('id="multi-select-mode"')
    expect(html).toContain('id="toolbar-overflow-toggle"')
    expect(html).toContain('id="toolbar-overflow-menu"')
    expect(html).toContain('role="group" aria-label="More controls"')
    expect(html).toContain('id="graph-shortcuts"')
    expect(html).toContain('id="graph-selection-bar"')
    expect(html).toContain('data-selection-action="connect"')
    expect(html).toContain('data-selection-action="details"')
    expect(html).toContain('data-selection-action="duplicate"')
    expect(html).toContain('data-selection-action="clear-clipboard"')
    expect(html).not.toContain('id="edit-selected"')
    expect(html).not.toContain('id="delete-selected"')
    expect(html).toContain('id="graph-clipboard-status"')
    expect(html).toContain('id="clear-clipboard"')
    expect(html).toContain('Paste (or onto selected edge)')
    expect(html).toContain('Select all nodes')
    expect(html).toContain('Multi-select nodes')
    expect(html).toContain('Inspect selected node details')
    expect(html).toContain('id="graph-modal"')
    expect(html).toContain('<h2 id="graph-modal-title"')
    expect(html).toContain('id="graph-history"')
    expect(html).not.toContain('id="graph-history" data-graph-role="history" data-toolbar-priority="primary" class="btn-group graph-history" hidden')
    expect(html).toContain('id="show-graph" data-graph-role="show-graph" class="btn btn-sm btn-outline-secondary"')
    expect(html).toContain('class="graph-zoom-hud"')
    expect(html).toContain('id="zoom-level"')
    expect(html).toContain('id="empty-undo"')

    // Shortcuts panel lives inside #graph-viewport so it anchors independently of toolbar height.
    expect(html.indexOf('id="graph-shortcuts"')).toBeGreaterThan(html.indexOf('id="graph-viewport"'))
    expect(html.indexOf('id="graph-shortcuts"')).toBeLessThan(html.indexOf('id="graph-selection-bar"'))
  })

  it('applies custom labels and escapes HTML special characters', () => {
    const html = createGraphEditorMarkup({
      labels: {
        item: 'task',
        graphName: 'Task graph',
        shortcutsTip: 'Check a task <script>"&\'',
        emptyMessage: 'Empty <board>',
      },
    })

    expect(html).toContain('aria-label="Add task"')
    expect(html).toContain('aria-label="Task graph controls"')
    expect(html).toContain('Empty &lt;board&gt;')
    expect(html).toContain('Tip: Check a task &lt;script&gt;&quot;&amp;&#39; ')
    expect(html).toContain('Add your first task')
    expect(html).not.toContain('<script>')
  })

  it('prefixes IDs and matching references for multi-instance pages', () => {
    const html = createGraphEditorMarkup({ idPrefix: 'sec-' })

    expect(html).toContain('id="sec-graph-canvas"')
    expect(html).toContain('id="sec-graph-viewport"')
    expect(html).toContain('href="#sec-graph-viewport"')
    expect(html).toContain('id="sec-multi-select-mode"')
    expect(html).toContain('id="sec-toolbar-overflow-toggle"')
    expect(html).toContain('aria-controls="sec-toolbar-overflow-menu"')
    expect(html).toContain('id="sec-toolbar-overflow-menu"')
    expect(html).toContain('for="sec-layout-direction"')
    expect(html).toContain('id="sec-layout-direction"')
    expect(html).toContain('aria-controls="sec-graph-shortcuts"')
    expect(html).toContain('id="sec-graph-shortcuts"')
    expect(html).toContain('id="sec-graph-clipboard-status"')
    expect(html).toContain('id="sec-clear-clipboard"')
    expect(html).toContain('aria-labelledby="sec-graph-modal-title"')
    expect(html).toContain('for="sec-graph-dump"')
    expect(html).toContain('data-graph-role="canvas"')
  })

  it('omits optional sections when disabled and restores inline edit/delete controls without selection bar', () => {
    const html = createGraphEditorMarkup({
      includeSelectionBar: false,
      includeShortcutsPanel: false,
      includeEmptyState: false,
      includeImportExport: false,
    })

    expect(html).not.toContain('id="graph-selection-bar"')
    expect(html).toContain('id="edit-selected"')
    expect(html).toContain('id="delete-selected"')
    expect(html).not.toContain('id="graph-shortcuts"')
    expect(html).not.toContain('id="toggle-shortcuts"')
    expect(html).not.toContain('id="graph-empty-state"')
    expect(html).not.toContain('id="empty-undo"')
    expect(html).not.toContain('id="graph-modal"')
    expect(html).not.toContain('id="export-graph"')
    expect(html).not.toContain('id="import-graph"')
    expect(html).not.toContain('id="show-graph"')
    expect(html).toContain('id="graph-canvas"')
    expect(html).toContain('id="add-node"')
    expect(html).toContain('id="zoom-level"')
    expect(html).not.toContain('id="insert-node-selected"')
    expect(html.match(/class="graph-toolbar__divider/g)).toHaveLength(2)
  })

  it('groups related toolbar controls from graph editing to layout, utilities, and overflow', () => {
    const html = createGraphEditorMarkup()
    expect(html).not.toContain('id="insert-node-selected"')
    expect(html).toContain('data-selection-action="insert"')
    expect(html).toContain('Add node (or insert on selected edge)')
    const markers = [
      'id="add-node"',
      'id="connect-mode"',
      'id="multi-select-mode"',
      'id="graph-history"',
      'graph-toolbar__divider--history',
      'id="layout-direction"',
      'id="layout-algorithm"',
      'id="export-graph"',
      'id="show-graph"',
      'id="toggle-shortcuts"',
      'id="toolbar-overflow-toggle"',
      'id="toolbar-overflow-menu"',
    ]

    const indices = markers.map((marker) => {
      const idx = html.indexOf(marker)
      expect(idx).toBeGreaterThan(-1)
      return idx
    })

    for (let i = 1; i < indices.length; i++) {
      expect(indices[i]).toBeGreaterThan(indices[i - 1])
    }
    expect(html.match(/class="graph-toolbar__divider/g)).toHaveLength(3)
  })
})
