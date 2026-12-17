# elkgraph

[![Netlify Status](https://api.netlify.com/api/v1/badges/f9eda8fb-8119-4eec-9132-e8a583361cf9/deploy-status)](https://app.netlify.com/projects/effervescent-pudding-8c590f/deploys)

![Demo screenshot](docs/screenshot.png)

A reusable TypeScript library for laying out directed graphs with [ELK](https://eclipse.dev/elk/) and rendering them as interactive SVG/DOM scenes. Edge creation and connection handling are inspired by [jsPlumb](https://jsplumbtoolkit.com/).

## Project structure

- [`src/`](src/index.ts) – reusable `elkgraph` library (`graph`, `layout`, `rendering`, `dom`, `canvas`, `editor`, `styles`)
- [`demo/`](demo/index.html) – standalone task-management demo app importing strictly from `'elkgraph'` and `'elkgraph/styles.css'`
- [`docs/`](docs/architecture.md) – architecture, usage, and demo documentation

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

`GraphEditor` renders the standard editor shell automatically into an empty container element, or binds to custom markup following `createGraphEditorMarkup()` / [`demo/index.html`](demo/index.html). `GraphEditor`'s built-in shell styles expect Bootstrap 5 CSS and Bootstrap Icons CSS (no Bootstrap JS is required); `GraphCanvas` only needs `elkgraph/styles.css`. Importing the library registers the `<graph-node>` custom element in browser environments while remaining safe to import in Node/SSR contexts.

## Build and test

```bash
npm run build        # build library ESM bundle, CSS, and declarations into dist/
npm run build:demo   # build the demo app into dist-demo/
npm run dev          # start the demo dev server
npm run typecheck    # run TypeScript across src/ and demo/
npm test             # run all unit tests across src/ and demo/
```

## Documentation

- [`docs/architecture.md`](docs/architecture.md) – project layout, layers, data flow, redundant-edge handling, and extension points
- [`docs/usage.md`](docs/usage.md) – library, canvas, and editor usage
- [`docs/demo.md`](docs/demo.md) – running and understanding the demo
