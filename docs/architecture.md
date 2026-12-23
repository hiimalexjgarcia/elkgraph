# Architecture

## Project layout

The repository separates the published library from the example app at the top level:

- `src/` – published `elkgraph` library (`src/index.ts`, layered TypeScript modules, and `src/styles/`).
- `demo/` – standalone task-management demo app (`demo/index.html`, `demo/main.ts`, `demo/task-graph.ts`, `demo/task-mode.ts`, `demo/demo.scss`). It imports strictly from `'elkgraph'` and `'elkgraph/styles.css'` and never reaches into internal `src/` paths.
- `dist/` – library build output (`dist/index.js`, `dist/index.d.ts`, `dist/styles.css`) produced by `npm run build`.
- `dist-demo/` – static demo bundle produced by `npm run build:demo` without modifying `dist/`.

## Layers

The library is split into six small layers plus styles. Each layer depends only on the layers above it in this list:

| Layer | Responsibility |
| --- | --- |
| `src/graph` | In-memory DAG model (`Graph`, nodes, edges), versioned JSON serialization/validation (`graph-serialization.ts`), snapshot undo/redo (`GraphHistory`), shared `Point`/`GraphPosition` geometry, and node sizing helpers (`node-geometry.ts`). Zero DOM or ELK dependencies. |
| `src/layout` | ELK integration (`elk-layout.ts`). `layoutGraph()` converts a `Graph` into positioned nodes and orthogonal edge routes. |
| `src/rendering` | Pure SVG rendering helpers: SVG edge paths (`svg-edge-renderer.ts`), crossing hops (`edge-intersections.ts`), and route interpolation (`edge-route-interpolation.ts`). |
| `src/dom` | Framework-free DOM event-path predicates and hit-testing (`interaction.ts`), reactive input modality tracking (`input-modality.ts`), plus `localStorage` graph and preference persistence (`storage.ts`). |
| `src/canvas` | Interactive browser canvas (`GraphCanvas`, `GraphSceneRenderer`, `LayoutTransition`, `GraphViewportController`, `GraphInteractionController`, `GraphNodeDragController`, `GraphConnectionController`, `<graph-node>` custom element, and `GraphNodeDetailsPopover`) with no toolbar, modal, or Bootstrap dependencies. |
| `src/editor` | Full graph editor UI (`GraphEditor`) composed from focused modules: `editor-labels.ts`, `editor-elements.ts`, `editor-template.ts`, `toolbar-overflow.ts`, `clipboard.ts`, `clipboard-actions.ts`, `selection-controller.ts`, `import-export-controller.ts` (with its built-in `EditorModal`), `shortcuts-controller.ts`, `context-menu.ts`, `selection-bar.ts`, `marquee-controller.ts`, and `long-press-detector.ts`. |
| `src/styles` | Modular SCSS (`index.scss`, `_canvas.scss`, `_popover.scss`, `_editor.scss`, `_theme.scss`) compiled to `dist/styles.css`. |
| `demo` | Demo entry point, sample graph, and task-management mode configured strictly through the library's public API. |

## Data flow

1. `Graph` owns the nodes and directed edges and enforces DAG rules: no duplicate edges, no cycles, and no unknown nodes. `GraphHistory` records pre-mutation graph snapshots for multi-level undo/redo.
2. `GraphEditor` wires the DOM shell (`editor-elements.ts` / `editor-template.ts`) to `GraphCanvas`, `GraphSelectionController`, `GraphClipboardActions`, `GraphImportExportController`, `GraphShortcutsController`, `GraphMarqueeSelectionController`, `GraphContextMenu`, and `GraphSelectionBar`.
3. `GraphCanvas.render()` asks `layoutGraph()` for positions, then `GraphSceneRenderer.sync()` creates or updates the `<graph-node>` elements and SVG edge routes.
4. After the scene syncs, `GraphCanvas` runs any `decorateNode` callback, dispatches a bubbling `graph-rendered` event, and updates `.graph-node-label-truncated` state so `<graph-node>` labels and `GraphNodeDetailsPopover` stay in sync.
5. `LayoutTransition` animates connected nodes and edge routes between the previous and next layout.
6. Canvas controllers (`GraphNodeDragController`, `GraphConnectionController`, `GraphViewportController`, `GraphInteractionController`) handle pointer input and report back through callbacks.

## Shared helpers

Some behaviour is deliberately centralised so the controllers stay small:

- `Graph.isReachable()` in [`src/graph/graph.ts`](../src/graph/graph.ts) is the single traversal used for cycle detection and redundant-edge detection.
- `isDangerousKey()` and `sanitizePosition()` in [`src/graph/graph-serialization.ts`](../src/graph/graph-serialization.ts) are shared by JSON import and clipboard parsing (`src/editor/clipboard.ts`).
- `connectNodes()` in [`src/canvas/connection-controller.ts`](../src/canvas/connection-controller.ts) validates and adds connections. Both click-to-connect and drag-to-connect use it, so their rules and messages stay in sync.
- `nodePositionFromCenter()` in [`src/graph/node-geometry.ts`](../src/graph/node-geometry.ts) converts a canvas centre point into a node's top-left position.
- `src/dom/interaction.ts` contains the event-path predicates (`isEditablePath`, `isInteractivePath`) and DOM lookup/hit-testing helpers shared by canvas/editor controllers and `<graph-node>`.
- `src/dom/storage.ts` centralises safe `localStorage` access for persisted graphs, layout preferences, and shortcuts panel visibility.
- `src/editor/editor-labels.ts` centralises item/graph label resolution, truncation, and clipboard summary formatting across the template, selection controller, clipboard actions, context menu, and editor status bar.

## Redundant (transient) connections

A redundant edge is one that is implied by other paths through the graph: if A connects to B and B connects to C, then a direct A→C edge is redundant because C is still reachable from A without it. The library computes a transitive reduction of the DAG and styles these edges differently to show they may be removable without changing reachability.

[`Graph.findRedundantEdgeIds()`](../src/graph/graph.ts) checks every edge `source → target` and marks it redundant when `target` remains reachable from `source` while that edge is ignored. Reachability uses the same depth-first traversal as cycle detection ([`isReachable`](../src/graph/graph.ts)), so both features share one implementation.

For example:

```text
C → A
C → B
B → A
```

Here `C → A` is redundant because `C → B → A` already connects C to A.

When a node is removed, [`Graph.removeNode`](../src/graph/graph.ts) reconnects each predecessor to each successor, adding edges that were previously implied through the removed node. Duplicate or cycle-creating edges are silently skipped.

During each render, [`GraphCanvas.render`](../src/canvas/graph-canvas.ts) passes the result of `findRedundantEdgeIds()` to [`GraphSceneRenderer.markRedundantEdges`](../src/canvas/scene-renderer.ts). That toggles the `graph-edge-redundant` class on each edge path:

```ts
path.classList.toggle('graph-edge-redundant', redundantIds.has(path.dataset.edgeId ?? ''))
```

In [`src/styles/_canvas.scss`](../src/styles/_canvas.scss), redundant edges are dashed amber (`#fd7e14`) and switch to blue (`#0d6efd`) when selected. Dark mode uses yellow (`#ffc107`) in [`src/styles/_theme.scss`](../src/styles/_theme.scss). Coverage lives in [`src/graph/graph.test.ts`](../src/graph/graph.test.ts).

## Demo task layer

The demo's task-management behaviour is not part of the library. [`demo/task-graph.ts`](../demo/task-graph.ts) configures `Graph<TaskNode>` via `defaultNodeLabel` and `normalizeNode` to add a `completed` flag and task-like labels for new nodes, then [`createTaskModeOptions()`](../demo/task-mode.ts) plugs task behaviour into `GraphEditor`:

- The checkbox is appended into `<graph-node>`'s named `<slot name="start">` leading slot, with label wrapping, overflow clipping, hover tooltips, and the touch details card all handled by `<graph-node>` and `GraphNodeDetailsPopover`.
- Readiness is derived from the existing graph edges with `Graph.getIncomingEdges()`: a task is ready when every direct predecessor is complete.
- `decorateNode`, `getNodeAriaLabel`, `getNodeDetails`, and `nodeRole` keep task state and ARIA descriptions in sync across renders, undo/redo, label edits, and checkbox toggles (`context.refreshNodes()`).
- Demo-only styles live in [`demo/demo.scss`](../demo/demo.scss).

The library only provides generic hooks here: `<slot name="start">`, label truncation/details popover, `decorateNode`/`nodeRole`/`getNodeAriaLabel`/`getNodeDetails`, `GraphOptions`, `storageKey`, `template`, the render event, neighbour queries, and label events. Task semantics stay in `demo/`.

## Extension points

- Custom node rendering via the `<graph-node>` custom element, its default slot, and its leading `<slot name="start">` accessory slot.
- `decorateNode`, `nodeRole`, `getNodeAriaLabel`, `getNodeDetails`, and `enableNodeDetailsPopover` on `GraphCanvasOptions` / `GraphEditorOptions`, plus `refreshNodes()` to re-sync decorations without re-running layout.
- The `graph-rendered` event on the canvas container for post-render decoration.
- Typed custom node data and default label generation via `Graph<TNode>` options (`defaultNodeLabel`, `normalizeNode`) and `nextUniqueLabel()`.
- Built-in editor shell generation via `GraphEditorOptions.template`, `createGraphEditorMarkup()`, and `renderGraphEditorShell()`, plus automatic `localStorage` persistence via `GraphEditorOptions.storageKey` or `loadStoredGraph()` / `saveStoredGraph()`.
- Node neighbour queries on `Graph`: `getNode()`, `getIncomingEdges()`, `getOutgoingEdges()`, `getPredecessorIds()` and `getSuccessorIds()`.
- Layout direction and algorithm via `GraphCanvasOptions`.
- Status and selection callbacks passed to `GraphCanvas` / `GraphEditor`, plus `GraphEditorOptions.onGraphChange` and `GraphEditor.recordHistory()` for persisting and recording custom mutations in the shared undo stack.

## Packaging

- Entry: [`src/index.ts`](../src/index.ts) (Node/SSR-safe; automatically registers `<graph-node>` in browser environments, and exports `registerGraphNodeElement()`).
- Styles: [`src/styles/index.scss`](../src/styles/index.scss) compiled to `dist/styles.css` and exported as `elkgraph/styles.css`.
- Library dependencies: zero runtime dependencies beyond the `elkjs` peer dependency (no Bootstrap JS dependency; `EditorModal` implements accessible modal behavior directly).
- Build outputs: `npm run build` produces `dist/index.js`, `dist/index.d.ts` (with per-module `.d.ts` files), and `dist/styles.css`; `npm run build:demo` outputs the static demo app to `dist-demo/`.
