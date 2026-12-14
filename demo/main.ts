import 'bootstrap/dist/css/bootstrap.css'
import 'bootstrap-icons/font/bootstrap-icons.css'
import 'elkgraph/styles.css'
import './demo.scss'
import { GraphEditor, loadStoredGraph } from 'elkgraph'
import { sampleGraph } from './fixtures/sample-graph'
import { TaskGraph } from './task-graph'
import { TaskMarkdownModal } from './task-markdown-modal'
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

let markdownModal: TaskMarkdownModal | undefined

// The task layer is a demo concern: it plugs checkboxes and dependency gating
// into the library's node decoration, label, and details-card hooks.
const editor = new GraphEditor(root, graph, {
  storageKey: STORAGE_KEY,
  exportFilename: 'task-graph.json',
  onGraphChange: () => markdownModal?.refresh(),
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

markdownModal = new TaskMarkdownModal({
  root,
  graph,
  title: 'Task graph',
  filename: 'task-graph.md',
})
markdownModal.mount()
