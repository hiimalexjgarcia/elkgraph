# elkgraph

![Demo screenshot](docs/screenshot.png)

A reusable TypeScript library for laying out directed graphs with [ELK](https://eclipse.dev/elk/) and rendering them as interactive SVG/DOM scenes. Edge creation and connection handling are inspired by [jsPlumb](https://jsplumbtoolkit.com/). The bundled demo is a small task-management app where edges express task dependencies.

## Install

```bash
npm install elkgraph elkjs
```

## Usage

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

`GraphEditor` renders the standard editor shell automatically into an empty container element, or binds to custom markup following the structure in `src/index.html` / `createGraphEditorMarkup()`. Importing the library also registers the `<graph-node>` custom element.

## Build and test

```bash
npm run build
npm test
```

## Documentation

- [`docs/architecture.md`](docs/architecture.md) – layers, data flow, redundant-edge handling and extension points
- [`docs/usage.md`](docs/usage.md) – library and editor usage
- [`docs/demo.md`](docs/demo.md) – running the demo
