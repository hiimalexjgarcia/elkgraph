# Demo

The demo is a small task-management app. Each node is a task; checking a task's
checkbox marks it complete and unlocks the tasks that depend on it. Tasks whose
predecessors are still incomplete are dimmed and their checkboxes are disabled.
Hovering a task shows its full label as a tooltip, which helps when long labels
are clipped by the node's fixed size. On touch devices, tapping a clipped label
opens a details card with the full text, its status, and an edit action. When the
graph is empty, the canvas offers an “Add your first task” button.

Tasks and dependencies support multi-level undo/redo (including task completion toggles and graph imports), multi-select (`Shift+Click`, `Shift+Drag`, `Ctrl/Cmd+A`), and copy/cut/paste/duplicate via keyboard shortcuts (`Ctrl/Cmd+C`, `X`, `V`, `D`, `Z`, `Shift+Z`, `A`) or context menus (right-click on desktop, long-press on touch, including pasting onto an edge or directly after a task). Copying a completed task resets completion on the copy while preserving it on cut. On touch and mobile devices, tapping a task or edge also opens a bottom action bar with undo, redo, edit, copy, cut, paste, and delete. Changes are saved automatically to `localStorage`.

You can export the task graph as a versioned JSON file (`task-graph.json`) from the toolbar or the JSON dialog (`G`), and import a graph from a `.json` file (toolbar, empty state, JSON dialog, or by dropping a file onto the canvas) or by pasting JSON directly into the dialog. Imported graphs preserve task completion flags and node positions, validate against cycles and invalid references, and can be undone with `Ctrl/Cmd+Z`.

The task layer is intentionally demo-only. `TaskGraph` configures `Graph<TaskNode>` with task default labels and completion normalization, and `createTaskModeOptions()` plugs checkboxes and dependency readiness into the library's leading node slot, `decorateNode`, `getNodeAriaLabel`, `getNodeDetails`, `template`, and `storageKey` hooks so the shipped library stays a generic graph editor.

Run the demo app:

```bash
npm install
npm run dev
```

Open http://localhost:5173.

Build production:

```bash
npm run build:demo
npm run preview
```

![Demo screenshot](screenshot.png)
