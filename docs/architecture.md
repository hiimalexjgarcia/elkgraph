# Architecture

The library is split into small layers. Each layer depends only on the layers above it in this list.

## Layers

| Layer | Responsibility |
| --- | --- |
| `lib/graph` | In-memory model (`Graph`, nodes, edges), versioned JSON serialization/validation (`graph-serialization.ts`), shared `Point`/`GraphPosition` geometry, and node sizing helpers. |
| `lib/layout` | ELK integration. `layoutGraph` converts a `Graph` into positioned nodes and orthogonal edge routes. |
| `lib/rendering` | Pure rendering helpers: SVG edge paths, crossing hops, and route interpolation. |
| `lib/dom` | Framework-free DOM event predicates shared by the app controllers and the custom elements. |
| `lib/app` | Browser controllers that connect the model to the DOM: canvas, editor, selection, history (`GraphHistory`), clipboard (`GraphClipboard`), storage (`graph-storage.ts`), drag, connection and viewport. |
| `lib/ui` | Custom elements (`<graph-node>`), reusable editor DOM shell (`graph-editor-template.ts`), touch clipped-label details card (`graph-node-details-popover.ts`), context menu, and optional touch bottom selection bar (`GraphSelectionBar`). |
| `demo` | Demo entry point, sample graph, and a demo-only task layer configured through the library's public hooks. |

## Data flow

1. `Graph` owns the nodes and directed edges. It also enforces the graph rules: no duplicate edges, no cycles, and no unknown nodes.
2. `GraphEditor` wires the page controls to `GraphCanvas`, `GraphSelectionController`, `GraphHistory` (`lib/app/graph-history.ts`), `GraphClipboard` (`lib/app/graph-clipboard.ts`), and `GraphSelectionBar` (`lib/ui/graph-selection-bar.ts`).
3. `GraphCanvas.render()` asks `layoutGraph` for positions, then `GraphSceneRenderer.sync()` creates or updates the DOM elements.
4. After the scene syncs, `GraphCanvas` runs any `decorateNode` callback, dispatches a bubbling `graph-rendered` event, and updates `.graph-node-label-truncated` state so `<graph-node>` labels and `GraphNodeDetailsPopover` stay in sync.
5. `LayoutTransition` animates nodes and edge routes between the previous and next layout.
6. Controllers (`GraphNodeDragController`, `GraphConnectionController`, `GraphViewportController`, `GraphInteractionController`) handle pointer input and report back through callbacks.

## Shared helpers

Some behaviour is deliberately centralised so the controllers stay small:

- `Graph.isReachable()` is the single traversal used for cycle detection and redundant-edge detection.
- `connectNodes()` in `lib/app/graph-connection-controller.ts` validates and adds connections. Both click-to-connect and drag-to-connect use it, so their rules and messages stay in sync.
- `nodePositionFromCenter()` in `lib/graph/node-geometry.ts` converts a canvas centre point into a node's top-left position.
- `lib/app/graph-dom.ts` contains the small DOM helpers shared by the controllers (finding nodes/edges on an event path and hit testing).
- `lib/dom/interaction.ts` contains the event-path predicates shared by the controllers and `<graph-node>` (editable fields and interactive controls).

## Redundant (transient) connections

A redundant edge is one that is implied by other paths through the graph: if A connects to B and B connects to C, then a direct A→C edge is redundant because C is still reachable from A without it. The library computes a transitive reduction of the DAG and styles these edges differently to show they may be removable without changing reachability.

[`Graph.findRedundantEdgeIds()`](../src/lib/graph/graph.ts) checks every edge `source → target` and marks it redundant when `target` remains reachable from `source` while that edge is ignored. Reachability uses the same depth-first traversal as cycle detection ([`isReachable`](../src/lib/graph/graph.ts)), so both features share one implementation.

For example:

```text
C → A
C → B
B → A
```

Here `C → A` is redundant because `C → B → A` already connects C to A.

When a node is removed, [`Graph.removeNode`](../src/lib/graph/graph.ts) reconnects each predecessor to each successor, adding edges that were previously implied through the removed node. Duplicate or cycle-creating edges are silently skipped.

During each render, [`GraphCanvas.render`](../src/lib/app/graph-canvas.ts) passes the result of `findRedundantEdgeIds()` to [`GraphSceneRenderer.markRedundantEdges`](../src/lib/app/graph-scene-renderer.ts). That toggles the `graph-edge-redundant` class on each edge path:

```ts
path.classList.toggle('graph-edge-redundant', redundantIds.has(path.dataset.edgeId ?? ''))
```

In [`src/scss/_graph-canvas.scss`](../src/scss/_graph-canvas.scss), redundant edges are dashed amber (`#fd7e14`) and switch to blue (`#0d6efd`) when selected. Dark mode uses yellow (`#ffc107`). Coverage lives in [`src/lib/graph/graph.test.ts`](../src/lib/graph/graph.test.ts).

## Demo task layer

The demo's task-management behaviour is not part of the library. [`src/demo/task-graph.ts`](../src/demo/task-graph.ts) configures `Graph<TaskNode>` via `defaultNodeLabel` and `normalizeNode` to add a `completed` flag and task-like labels for new nodes, then [`createTaskModeOptions()`](../src/demo/task-mode.ts) plugs task behaviour into `GraphEditor`:

- The checkbox is appended into `<graph-node>`'s named `<slot name="start">` leading slot, with label wrapping, overflow clipping, hover tooltips, and the touch details card all handled by `<graph-node>` and `GraphNodeDetailsPopover`.
- Readiness is derived from the existing graph edges with `Graph.getIncomingEdges()`: a task is ready when every direct predecessor is complete.
- `decorateNode`, `getNodeAriaLabel`, `getNodeDetails`, and `nodeRole` keep task state and ARIA descriptions in sync across renders, undo/redo, label edits, and checkbox toggles (`context.refreshNodes()`).
- Demo-only styles live in [`src/demo/task-mode.scss`](../src/demo/task-mode.scss).

The library only provides generic hooks here: `<slot name="start">`, label truncation/details popover, `decorateNode`/`nodeRole`/`getNodeAriaLabel`/`getNodeDetails`, `GraphOptions`, `storageKey`, `template`, the render event, neighbour queries, and label events. Task semantics stay in `src/demo`.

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

- Entry: `src/index.ts` (also registers the `<graph-node>` element).
- Styles: `src/scss` (shipped as a separate CSS file).
- Build: TypeScript declarations plus Vite library mode.
