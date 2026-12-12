import '../lib/ui/graph-node-element'
import 'bootstrap/dist/css/bootstrap.css'
import 'bootstrap-icons/font/bootstrap-icons.css'
import '../scss/styles.scss'
import './task-mode.scss'
import { GraphEditor } from '../lib/app/graph-editor'
import { exportGraphJson, parseGraphJson } from '../lib/graph/graph-serialization'
import { sampleGraph } from './fixtures/sample-graph'
import { TaskGraph } from './task-graph'
import { TaskMode } from './task-mode'

const STORAGE_KEY = 'task-graph-state'

function loadGraph(): TaskGraph {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const result = parseGraphJson(raw)
      if (result.ok) {
        return new TaskGraph(result.data.nodes, result.data.edges)
      }
    }
  } catch {
    // Ignore corrupt storage and fall back to sample.
  }
  return sampleGraph
}

function saveGraph(graph: TaskGraph): void {
  try {
    localStorage.setItem(STORAGE_KEY, exportGraphJson(graph))
  } catch {
    // Ignore restricted or full storage.
  }
}

const graph = loadGraph()

const root = document.querySelector<HTMLElement>('#graph-editor')
if (!root) {
  throw new Error('Graph editor root element not found')
}

const canvas = root.querySelector<HTMLElement>('#graph-canvas')
if (!canvas) {
  throw new Error('Graph canvas element not found')
}

// The task layer is a demo concern: it decorates the library's nodes and
// derives readiness from the graph's existing edge data.
let editor: GraphEditor | undefined
const taskMode = new TaskMode(
  graph,
  canvas,
  () => saveGraph(graph),
  (label, message, mutate) => {
    // Completion toggles become undoable alongside library edits.
    if (editor) {
      editor.recordHistory(label, message, mutate)
    } else {
      mutate()
    }
  },
)
taskMode.mount()

editor = new GraphEditor(root, graph, {
  onGraphChange: () => saveGraph(graph),
  exportFilename: 'task-graph.json',
})
editor.mount()

window.addEventListener('beforeunload', () => {
  saveGraph(graph)
})
