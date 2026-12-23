# Demo

The demo is a standalone task-management application living in [`demo/`](../demo/index.html) outside the library source tree (`src/`). It imports strictly from `'elkgraph'` and `'elkgraph/styles.css'`, showing how an application layers domain semantics on top of the generic library.

Each node is a task; checking a task's checkbox marks it complete and unlocks the tasks that depend on it, while unchecking a task also unchecks all of its dependent tasks. Tasks whose predecessors are still incomplete are dimmed and their checkboxes are disabled. Active (ready and incomplete) tasks also display a progress fill proportional to the selected percentage; on pointer devices an inline progress slider runs along the bottom edge, while on touch input progress scrubbing uses the `44px` slider inside the details card to avoid accidental slider hits on small nodes. Dragging either slider to 100% completes the task and unlocks downstream tasks, while completed and blocked tasks hide the slider. Hovering a task shows its full label as a tooltip, which helps when long labels are clipped by the node's fixed size. On touch taps on a clipped label—or on any device via the selection bar **Details** button or `I`—a details card opens with the full text, status, an edit action, and full-size (`44px`) completion and progress slider controls. When the graph is empty, the canvas offers an “Add your first task” button.

Tasks and dependencies support multi-level undo/redo (with count badges on the permanent top toolbar controls), multi-select (`Shift+Click`, `Shift+Drag`, `Ctrl/Cmd+A`, or the toolbar **Multi-select** toggle), and copy/cut/paste/duplicate via keyboard shortcuts (`Ctrl/Cmd+C`, `X`, `V`, `D`, `Z`, `Shift+Z`, `A`, `I`), the universal contextual selection bar (floating bottom-center pill on `>= 768px`, docked footer on narrow/short-landscape viewports), or context menus (right-click on desktop, long-press on touch, including pasting onto an edge, pasting directly after a task, or selecting all tasks). On narrow screens, secondary toolbar controls—including the Markdown button—automatically move into the `⋯` overflow menu. Copying a completed or partially completed task resets completion and progress on the copy while preserving them on cut. Changes are saved automatically to `localStorage`.

You can export the task graph as a versioned JSON file (`task-graph.json`) from the toolbar or the JSON dialog (`G`), and import a graph from a `.json` file (toolbar, empty state, JSON dialog, or by dropping a file onto the canvas) or by pasting JSON directly into the dialog. Imported graphs preserve task completion flags, progress percentages, and node positions, validate against cycles and invalid references, and can be undone with `Ctrl/Cmd+Z`.

You can also view the network as a topologically ordered GitHub-Flavored Markdown checklist from the toolbar Markdown button or by pressing `M`. The Markdown dialog lets you switch between raw Markdown source and a rendered checklist preview with each task's completion status, active progress percentage (for partially completed ready tasks), and dependencies, copy the Markdown to the clipboard, or download it as `task-graph.md`.

## How the demo plugs into `elkgraph`

- [`demo/index.html`](../demo/index.html) & [`demo/main.ts`](../demo/main.ts) – mounts `GraphEditor` with `storageKey`, `exportFilename`, and task-oriented `template.labels`, and wires `TaskMarkdownModal` to `onGraphChange`.
- [`demo/task-graph.ts`](../demo/task-graph.ts) – defines `TaskGraph` (`Graph<TaskNode>`) using `defaultNodeLabel` and `normalizeNode`, plus `isNodeCompleted()`, `getNodeProgress()`, `normalizeTaskProgress()`, `setTaskProgress()`, `setTaskCompletion()`, and `isTaskReady()`.
- [`demo/task-mode.ts`](../demo/task-mode.ts) – exports `createTaskModeOptions()`, plugging checkboxes, active-task progress sliders, and readiness state into `GraphEditor`'s `<slot name="start">`, `decorateNode`, `nodeRole`, `getNodeAriaLabel`, `getNodeDetails`, and `transformPastedNode` hooks.
- [`demo/task-markdown.ts`](../demo/task-markdown.ts) – sorts tasks topologically (`sortTasksTopologically`) and formats them into a GitHub-Flavored Markdown checklist (`formatTaskGraphMarkdown`).
- [`demo/task-markdown-modal.ts`](../demo/task-markdown-modal.ts) – implements `TaskMarkdownModal`, adding the toolbar button, `M` shortcut, raw Markdown / rendered preview toggle, copy, and `.md` download.
- [`demo/demo.scss`](../demo/demo.scss) – styles task completion/blocking, the Markdown modal, the GitHub ribbon, and demo page dark-mode background.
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
