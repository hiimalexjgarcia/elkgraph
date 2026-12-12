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

`GraphEditor` reads the toolbar and canvas elements by id from `root`. Use the markup in [`src/index.html`](../src/index.html) as the reference layout. If present, the optional `#layout-direction-icon` and `#layout-algorithm-icon` elements get a `bi-*` class that matches the current layout selection. `GraphEditor` also persists the selected layout direction (`graph-layout-direction`) and algorithm (`graph-layout-algorithm`) in `localStorage` across refreshes. The shortcuts panel opens by default on pointer devices, stays closed on narrow or touch-first devices, and can always be toggled from the toolbar. On touch-first devices it also lists the touch gestures. An optional `#empty-add-node` button adds the first node directly, and an optional `#empty-import-graph` button opens file import, so an empty-state card can offer primary actions.

Fit-to-screen keeps at least `0.9` zoom on touch-first devices so node labels stay legible; when the graph is larger than the viewport it is pannable and pinch-zoomable below that point.

## Undo, redo and clipboard

`GraphEditor` keeps a snapshot history of the last 50 graph changes (including node adds, deletes, connections, label edits, and isolated-node drags) and supports copy, cut, paste and duplicate for the selected node.

| Action | Shortcut |
| --- | --- |
| Undo | `Ctrl/Cmd+Z` |
| Redo | `Ctrl/Cmd+Shift+Z` or `Ctrl/Cmd+Y` |
| Copy node | `Ctrl/Cmd+C` |
| Cut node | `Ctrl/Cmd+X` |
| Paste | `Ctrl/Cmd+V` |
| Duplicate node | `Ctrl/Cmd+D` |

Every action is also in the node and empty-space context menus, so touch users reach them with a long-press. The optional `#undo-last` and `#redo-last` buttons live in a `.graph-history` element; they are disabled when the matching stack is empty and expose the action name in their tooltip.

On touch and narrow viewports, an optional `#graph-selection-bar` element containing `[data-selection-action]` buttons (`undo`, `redo`, `edit`, `copy`, `cut`, `insert`, `paste`, `delete`, `add`) acts as a bottom contextual toolbar. When `#graph-selection-bar` is present, it replaces the status-row `#graph-history` buttons on coarse/narrow viewports and automatically hides while inline label editing is active.

Copy takes the node only. Cut also takes its incident edges, and paste reconnects them; edges whose endpoint is gone or that would duplicate or create a cycle are skipped. Once a cut fragment is pasted, subsequent pastes downgrade to copies so they do not re-wire incident edges or re-import the stale cut payload. Pasted nodes get new IDs and de-duplicated `(copy)` labels when an identical label already exists.

Fragments are also written to the system clipboard as a versioned JSON envelope, so a paste in another tab works on desktop when the browser allows clipboard writes. Same-tab paste uses the in-memory fragment and does not depend on clipboard permissions.

Shortcuts are ignored while a label input or another editable field has focus, and `Ctrl/Cmd+C` is left to the browser when text is selected. Clipboard and history commands can also be called directly:

```ts
editor.copySelection()
editor.cutSelection()
await editor.paste()
editor.duplicateSelection()
editor.undo()
editor.redo()
```

Demo-specific mutations can join the same history through the recorder hook:

```ts
editor.recordHistory('Toggle task completion', 'Completion restored.', () => {
  task.completed = !task.completed
})
```

`GraphEditorOptions.onGraphChange` runs after every recorded change, undo and redo, which makes it a convenient persistence point.

## Exporting and importing JSON

Graphs serialize to a versioned JSON envelope (`{ version: 1, nodes, edges }`) that preserves node positions and extra own properties (such as the demo's `completed` flag). `parseGraphJson` / `parseGraphData` also accept unversioned `{ nodes, edges }` payloads and enforce all DAG invariants (unique non-empty IDs, valid endpoints, no self-loops, no duplicate edges, no cycles).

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

## GraphCanvas (without the editor UI)

`GraphEditor` is a convenience wrapper around `GraphCanvas`. You can mount the canvas directly:

```ts
import { GraphCanvas } from 'elkgraph'

const canvas = new GraphCanvas(
  container,   // #graph-canvas
  graph,
  viewport,    // #graph-viewport
  surface,     // #graph-surface
  (message) => console.log(message), // status callback
  (nodeId) => console.log('selected', nodeId), // node selection callback
  { layoutDirection: 'RIGHT', layoutAlgorithm: 'layered' },
)

canvas.mount()
```

The canvas needs the same viewport/surface wrapper structure as the demo. See [`src/index.html`](../src/index.html).

## Reacting to renders

The canvas dispatches a bubbling `graph-rendered` event on its container after each completed render, once the node elements exist:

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

The demo stores the graph in `localStorage` and reloads it on the next visit. See [`src/demo/main.ts`](../src/demo/main.ts).

## Notes

- `elkjs` is a peer dependency.
- Bootstrap CSS is only needed by the demo UI, not by the canvas itself.
- Importing the package registers the `<graph-node>` custom element.
