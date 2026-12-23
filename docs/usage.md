# Usage

## Basic editor

```ts
import { Graph, GraphEditor } from 'elkgraph'
import 'elkgraph/styles.css'

const graph = new Graph(
  [
    { id: 'a', label: 'A' },
    { id: 'b', label: 'B' },
  ],
  [{ id: 'ab', sourceNodeId: 'a', targetNodeId: 'b' }],
)

const root = document.querySelector<HTMLElement>('#graph-editor')
if (!root) {
  throw new Error('Graph editor root not found')
}

const editor = new GraphEditor(root, graph)
editor.mount()
```

If `root` does not already contain a `#graph-canvas` / `[data-graph-role="canvas"]` element, `GraphEditor` automatically renders the standard toolbar, status row, shortcuts panel, viewport, touch selection bar, and JSON import/export modal via `renderGraphEditorShell()`. That default shell uses Bootstrap 5 CSS and Bootstrap Icons CSS for layout and icons (no Bootstrap JavaScript is required). You can customize the generated shell with `options.template` (entity labels, optional sections, or an `idPrefix` for multi-editor pages) or call `createGraphEditorMarkup()` / `renderGraphEditorShell()` directly:

```ts
const editor = new GraphEditor(root, graph, {
  template: {
    labels: {
      item: 'step',
      graphName: 'Workflow',
      shortcutsTip: 'Connect steps to define execution order.',
    },
    idPrefix: 'workflow-',
    includeSelectionBar: true,
    includeShortcutsPanel: true,
    includeEmptyState: true,
    includeImportExport: true,
  },
})
```

You can also supply your own markup with the matching `data-graph-role` attributes or legacy IDs. If present, the optional `#layout-direction-icon` and `#layout-algorithm-icon` elements get a `bi-*` class that matches the current layout selection. `GraphEditor` persists the selected layout direction (`graph-layout-direction`) and algorithm (`graph-layout-algorithm`) in `localStorage` across refreshes. The top toolbar stays on a single row at every width via a Priority+ overflow (`⋯`) menu (`#toolbar-overflow-toggle` / `#toolbar-overflow-menu`) that keeps core controls (`Add`, `Connect`, `Multi-select`, `Undo`, `Redo`) pinned and moves secondary controls into the popover as space tightens. The shortcuts panel starts closed on fresh sessions (and on narrow or touch-first viewports) and can always be toggled from the toolbar or with `?`. It anchors inside `#graph-viewport` and lists touch gestures when touch input is active. An optional `#empty-add-node` button adds the first node directly, and an optional `#empty-import-graph` button opens file import, so an empty-state card can offer primary actions.

Fit-to-screen keeps viewport-aware minimum zoom floors on touch input (`0.85` on compact portrait phones `< 576px`, `0.75` on narrow screens `576–767px`, `0.65` on tablets `>= 768px`, and `0.55` on short landscape phones `<= 500px` tall) so node labels stay legible while avoiding clipped graphs; pointer devices can fit down to `0.25`. Plain wheel / two-finger trackpad scrolling pans the canvas, while `Ctrl/Cmd+Wheel` and pinch zoom.

## Undo, redo and clipboard

`GraphEditor` keeps a snapshot history of the last 50 graph changes (including node adds, deletes, connections, label edits, and isolated-node drags) and supports single- or multi-node selection (`Shift+Click`, `Shift+Drag` marquee, or `Ctrl/Cmd+A`) with copy, cut, paste, and duplicate.

| Action | Shortcut |
| --- | --- |
| Undo | `Ctrl/Cmd+Z` |
| Redo | `Ctrl/Cmd+Shift+Z` or `Ctrl/Cmd+Y` |
| Copy selection | `Ctrl/Cmd+C` |
| Cut selection | `Ctrl/Cmd+X` |
| Paste | `Ctrl/Cmd+V` |
| Duplicate selection | `Ctrl/Cmd+D` |
| Select all | `Ctrl/Cmd+A` |
| Multi-select | `Shift+Click` / `Shift+Drag` |

Every action is also in the node, edge, and empty-space context menus (with keyboard shortcut hints on pointer devices and custom `item` labels), so touch users reach them with a long-press. When the clipboard has content:

- The empty-space context menu pastes at the clicked canvas coordinates, while repeated `Ctrl/Cmd+V` pastes cascade their offset (`+40px` per step).
- The node context menu offers **Paste ... after** to wire the pasted fragment directly downstream of the target node.
- The edge context menu offers **Paste ... here** to insert the pasted fragment between the edge's connected nodes (and pasting via `Ctrl/Cmd+V` or the touch selection bar **Paste** button while an edge is selected does the same).
- On desktop viewports, the status row shows the active clipboard summary with a quick clear button; newly pasted nodes pulse briefly to highlight where they landed.

The `#undo-last` and `#redo-last` buttons live permanently in the top toolbar's `.graph-history` group with count badges; they are disabled when the matching stack is empty and expose the action name in their tooltip.

An optional `#graph-selection-bar` element containing `[data-selection-action]` buttons (`edit`, `connect`, `details`, `insert`, `copy`, `cut`, `duplicate`, `paste`, `clear-clipboard`, `delete`) acts as a universal contextual selection and clipboard bar inside `.graph-workspace`:

- **Desktop / wide tablet (`>= 992px` container width):** floating bottom-center pill with icons and labels.
- **Tablet / compact desktop (`768–991px`):** compact icon-only floating bottom-center pill that clears the bottom-left zoom HUD.
- **Narrow (`<= 767px`) or short landscape (`<= 500px` tall):** docked footer below `#graph-viewport` (stacking icon over label at `<= 575px`).

When `includeSelectionBar` is `true` (default), `#edit-selected` and `#delete-selected` are omitted from the top toolbar to avoid duplication; pass `includeSelectionBar: false` to keep them in the top toolbar. The bar automatically hides while inline label editing is active.

Input modality is tracked live via `InputModalityTracker` (`data-input-mode="touch" | "pointer"`, `data-has-keyboard="true" | "false"`), and endpoint drag-to-connect stays enabled for mouse and pen/stylus even on coarse-primary tablets (ignoring only finger `touch` presses on endpoints). Press `I` or click **Details** in the selection bar to open `GraphNodeDetailsPopover` on any device.

Copy takes the selected nodes and any edges whose endpoints are both inside the selection. Cut also takes incident edges, and paste reconnects them; edges whose endpoint is gone or that would duplicate or create a cycle are skipped. Once a cut fragment is pasted, subsequent pastes downgrade to copies so they do not re-wire incident edges or re-import the stale cut payload. Pasted nodes get new IDs and de-duplicated `(copy)` labels (without nesting `(copy) (copy)`) when an identical label already exists. Pass `transformPastedNode(node, kind)` in `GraphEditorOptions` to customize or reset domain fields on pasted copies.

Fragments are also written to the system clipboard as a versioned JSON envelope, so a paste in another tab works on desktop when the browser allows clipboard writes. Same-tab paste uses the in-memory fragment and does not depend on clipboard permissions.

Shortcuts are ignored while a label input or another editable field has focus, and `Ctrl/Cmd+C` is left to the browser when text is selected. Clipboard, selection, and history commands can also be called directly:

```ts
editor.selectAll()
editor.copySelection()
editor.cutSelection()
await editor.paste()
await editor.paste({ standalone: true, position: { x: 160, y: 120 } })
await editor.pasteOnEdge(edgeId)
await editor.pasteAfterNode(nodeId)
editor.clearClipboard()
editor.duplicateSelection()
editor.undo()
editor.redo()
```

Consumer-specific mutations can join the same history through the recorder hook:

```ts
editor.recordHistory('Toggle task completion', 'Completion restored.', () => {
  task.completed = !task.completed
})
```

`GraphEditorOptions.onGraphChange` runs after every recorded change, undo and redo, which makes it a convenient persistence point. `GraphHistory` is also exported directly from `'elkgraph'` for custom `GraphCanvas` integrations.

## Exporting and importing JSON

Graphs serialize to a versioned JSON envelope (`{ version: 1, nodes, edges }`) that preserves node positions and extra own properties (such as custom domain flags). `parseGraphJson` / `parseGraphData` also accept unversioned `{ nodes, edges }` payloads and enforce all DAG invariants (unique non-empty IDs, valid endpoints, no self-loops, no duplicate edges, no cycles).

```ts
import { exportGraphJson, parseGraphJson, serializeGraph } from 'elkgraph'

const json = exportGraphJson(graph)
const parsed = parseGraphJson(json)
if (parsed.ok) {
  graph.replace(parsed.data.nodes, parsed.data.edges)
}
```

`GraphEditor` also provides programmatic export/import helpers and wires optional toolbar/modal/empty-state controls (`#export-graph`, `#import-graph`, `#empty-import-graph`, `#import-graph-input`, `#download-graph-json`, `#import-graph-file`, `#import-graph-json`, `#graph-import-error`) as well as drag-and-drop onto `#graph-viewport`:

```ts
const editor = new GraphEditor(root, graph, { exportFilename: 'task-graph.json' })
const jsonText = editor.exportJson()
editor.downloadGraph()
const result = await editor.importGraphJson(jsonText)
```

Imports replace the graph in place via `Graph.replace()` as a single undoable history entry.

## Graph model

```ts
import { Graph } from 'elkgraph'

const graph = new Graph(
  [{ id: 'a', label: 'A', position: { x: 40, y: 40 } }],
  [],
)

const node = graph.addNode({ x: 200, y: 100 })
graph.addEdge('a', node.id)
graph.updateNodeLabel(node.id, 'Renamed')
```

Positions are optional. Isolated nodes keep the position you give them; connected nodes are positioned by the layout engine.

Invalid operations throw an error:

```ts
try {
  graph.addEdge('a', node.id) // duplicate edge
} catch (error) {
  console.error(error)
}
```

## Custom node data and default labels

`Graph<TNode>` accepts optional `defaultNodeLabel` and `normalizeNode` options so apps with domain-specific node fields can reuse `Graph` directly or via a minimal subclass:

```ts
interface StepNode extends GraphNode {
  done: boolean
}

const graph = new Graph<StepNode>(
  [{ id: 'a', label: 'A' }],
  [],
  {
    defaultNodeLabel: 'New step',
    normalizeNode: (node) => ({
      ...node,
      done: (node as Partial<StepNode>).done === true,
    }),
  },
)
```

`nextUniqueLabel(base, existingLabels)` is also exported for generating non-colliding incremental labels.

## Persisting to `localStorage`

Pass `storageKey` (and optionally a custom `storage`) in `GraphEditorOptions` to persist edits automatically on recorded changes and `beforeunload`, and use `loadStoredGraph` / `loadStoredGraphData` / `saveStoredGraph` for startup loading:

```ts
import { Graph, GraphEditor, loadStoredGraph } from 'elkgraph'

const STORAGE_KEY = 'my-graph-state'
const graph = loadStoredGraph(
  STORAGE_KEY,
  (nodes, edges) => new Graph(nodes, edges),
  () => new Graph([], []),
)

const editor = new GraphEditor(root, graph, {
  storageKey: STORAGE_KEY,
})
```

## GraphCanvas (without the editor UI)

`GraphEditor` wraps `GraphCanvas` with the toolbar, selection bar, context menu, and JSON modal. If you want to embed only the interactive graph canvas without Bootstrap CSS, mount `GraphCanvas` directly inside a three-element viewport/surface/canvas container:

```html
<div id="graph-viewport" class="graph-viewport">
  <div id="graph-surface" class="graph-surface">
    <div id="graph-canvas" class="graph-canvas"></div>
  </div>
</div>
```

```ts
import { Graph, GraphCanvas, GraphHistory } from 'elkgraph'
import 'elkgraph/styles.css'

const graph = new Graph([{ id: 'a', label: 'A' }], [])
const history = new GraphHistory(graph)

const canvas = new GraphCanvas(
  container,   // #graph-canvas
  graph,
  viewport,    // #graph-viewport
  surface,     // #graph-surface
  (message) => console.log(message), // status callback
  (nodeId) => console.log('selected', nodeId), // node selection callback
  { layoutDirection: 'RIGHT', layoutAlgorithm: 'layered', history },
)

canvas.mount()
```

## Decorating nodes and touch details popover

`GraphCanvas` and `GraphEditor` support first-class node decoration and accessible-label hooks alongside the `graph-rendered` event:

- `decorateNode(element, node, context)` runs after scene sync and inline label edits; `context.recordHistory(...)` records custom mutations in the shared undo stack and `context.refreshNodes()` re-syncs all node decorations without re-running layout.
- `nodeRole`, `getNodeAriaLabel`, and `getNodeDetails(node, graph, context)` customize each `<graph-node>` element's ARIA role, accessible name, and details card metadata (including optional `renderExtra(container)` controls for touch-friendly editing inside the popover).
- `<graph-node>` provides a `<slot name="start">` leading slot (with a 44 px touch-target area) alongside the default slot, sets native `title` hover tooltips on `.graph-node-label`, fades clipped labels (`.graph-node-label-truncated`), and opens `GraphNodeDetailsPopover` on touch taps on clipped labels, via the selection bar **Details** button, or with `I` (disable with `enableNodeDetailsPopover: false`).

```ts
const editor = new GraphEditor(root, graph, {
  nodeRole: 'group',
  getNodeAriaLabel: (node) => `Step: ${node.label}`,
  getNodeDetails: (node) => ({ subtitle: 'Step', ariaLabel: 'Step details' }),
  decorateNode: (element, node, context) => {
    // Append a leading slot="start" accessory and toggle classes here.
  },
})
```

You can also listen to `graph-rendered` directly on `#graph-canvas`:

```ts
container.addEventListener('graph-rendered', () => {
  container.querySelectorAll('graph-node').forEach((node) => {
    // Decorate or inspect the rendered node here.
  })
})
```

Interactive light-DOM children inside a node (inputs, buttons, links, selects and contenteditable elements) handle their own activation without starting the label editor. Add `data-graph-edit="ignore"` to another element to opt it out of label editing too.

Node neighbour queries are available on the model:

```ts
graph.getNode('build')                 // node or undefined
graph.getIncomingEdges('build')        // edges whose target is the node
graph.getOutgoingEdges('build')        // edges whose source is the node
graph.getPredecessorIds('build')       // ['plan']
graph.getSuccessorIds('build')         // direct successors
```

## Demo persistence

The demo uses `loadStoredGraph` and `GraphEditorOptions.storageKey` to persist the graph in `localStorage`. See [`demo/main.ts`](../demo/main.ts).

## Notes

- `elkjs` is a peer dependency.
- `GraphCanvas` needs only `elkgraph/styles.css`; Bootstrap 5 CSS and Bootstrap Icons CSS are only needed if you use `GraphEditor`'s default shell markup (no Bootstrap JS is required).
- Importing `'elkgraph'` registers the `<graph-node>` custom element in browser environments while remaining safe in Node/SSR contexts.
