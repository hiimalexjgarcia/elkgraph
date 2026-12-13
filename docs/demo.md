# Demo

The demo is a standalone task-management application living in [`demo/`](../demo/index.html) outside the library source tree (`src/`). It imports strictly from `'elkgraph'` and `'elkgraph/styles.css'`, showing how an application layers domain semantics on top of the generic library.

Each node is a task; checking a task's checkbox marks it complete and unlocks the tasks that depend on it. Tasks whose predecessors are still incomplete are dimmed and their checkboxes are disabled. Hovering a task shows its full label as a tooltip, which helps when long labels are clipped by the node's fixed size. On touch devices, tapping a clipped label opens a details card with the full text, its status, and an edit action. When the graph is empty, the canvas offers an “Add your first task” button.

Tasks and dependencies support multi-level undo/redo (including task completion toggles and graph imports), multi-select (`Shift+Click`, `Shift+Drag`, `Ctrl/Cmd+A`), and copy/cut/paste/duplicate via keyboard shortcuts (`Ctrl/Cmd+C`, `X`, `V`, `D`, `Z`, `Shift+Z`, `A`) or context menus (right-click on desktop, long-press on touch, including pasting onto an edge or directly after a task). Copying a completed task resets completion on the copy while preserving it on cut. On touch and mobile devices, tapping a task or edge also opens a bottom action bar with undo, redo, edit, copy, cut, paste, and delete. Changes are saved automatically to `localStorage`.

You can export the task graph as a versioned JSON file (`task-graph.json`) from the toolbar or the JSON dialog (`G`), and import a graph from a `.json` file (toolbar, empty state, JSON dialog, or by dropping a file onto the canvas) or by pasting JSON directly into the dialog. Imported graphs preserve task completion flags and node positions, validate against cycles and invalid references, and can be undone with `Ctrl/Cmd+Z`.

## How the demo plugs into `elkgraph`

- [`demo/index.html`](../demo/index.html) & [`demo/main.ts`](../demo/main.ts) – mounts `GraphEditor` with `storageKey`, `exportFilename`, and task-oriented `template.labels`.
- [`demo/task-graph.ts`](../demo/task-graph.ts) – defines `TaskGraph` (`Graph<TaskNode>`) using `defaultNodeLabel` and `normalizeNode`, plus `isNodeCompleted()` and `isTaskReady()`.
- [`demo/task-mode.ts`](../demo/task-mode.ts) – exports `createTaskModeOptions()`, plugging checkboxes and readiness state into `GraphEditor`'s `<slot name="start">`, `decorateNode`, `nodeRole`, `getNodeAriaLabel`, `getNodeDetails`, and `transformPastedNode` hooks.
- [`demo/demo.scss`](../demo/demo.scss) – styles task completion/blocking, the GitHub ribbon, and demo page dark-mode background.
- [`demo/fixtures/sample-graph.ts`](../demo/fixtures/sample-graph.ts) – initial sample `TaskGraph` used when `localStorage` is empty.

Run the demo app:

```bash
npm install
npm run dev
```

Open http://localhost:5173.

Build production demo into `dist-demo/` (without touching the library output in `dist/`):

```bash
npm run build:demo
npm run preview
```

![Demo screenshot](screenshot.png)
