import '../lib/ui/graph-node-element'
import 'bootstrap/dist/css/bootstrap.css'
import 'bootstrap-icons/font/bootstrap-icons.css'
import '../scss/styles.scss'
import './task-mode.scss'
import { GraphEditor } from '../lib/app/graph-editor'
import { loadStoredGraph } from '../lib/app/graph-storage'
import { sampleGraph } from './fixtures/sample-graph'
import { TaskGraph } from './task-graph'
import { createTaskModeOptions } from './task-mode'

const STORAGE_KEY = 'task-graph-state'

const graph = loadStoredGraph(
  STORAGE_KEY,
  (nodes, edges) => new TaskGraph(nodes, edges),
  () => sampleGraph,
)

const root = document.querySelector<HTMLElement>('#graph-editor')
if (!root) {
  throw new Error('Graph editor root element not found')
}

// The task layer is a demo concern: it plugs checkboxes and dependency gating
// into the library's node decoration, label, and details-card hooks.
const editor = new GraphEditor(root, graph, {
  storageKey: STORAGE_KEY,
  exportFilename: 'task-graph.json',
  template: {
    labels: {
      item: 'task',
      graphName: 'Task graph',
      shortcutsTip: 'check a task to unlock tasks that depend on it.',
    },
  },
  ...createTaskModeOptions(),
})
editor.mount()
