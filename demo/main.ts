import 'bootstrap/dist/css/bootstrap.css'
import 'bootstrap-icons/font/bootstrap-icons.css'
import 'elkgraph/styles.css'
import './demo.scss'
import { exportGraphJson, GraphEditor, loadStoredGraph } from 'elkgraph'
import { sampleGraph } from './fixtures/sample-graph'
import { TaskGraph } from './task-graph'
import { TaskMarkdownModal } from './task-markdown-modal'
import { createTaskModeOptions, mountTaskProgressIndicator } from './task-mode'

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
let taskProgress: ReturnType<typeof mountTaskProgressIndicator> | undefined

// The task layer is a demo concern: it plugs checkboxes and dependency gating
// into the library's node decoration, label, and details-card hooks.
const editor = new GraphEditor(root, graph, {
  storageKey: STORAGE_KEY,
  exportFilename: 'task-graph.json',
  onGraphChange: () => {
    markdownModal?.refresh()
    taskProgress?.refresh()
  },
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

taskProgress = mountTaskProgressIndicator(root, graph)
root.addEventListener('graph-rendered', () => taskProgress?.refresh())

const emptyActions = root.querySelector<HTMLElement>('.graph-empty-state .d-flex')
if (emptyActions) {
  const loadSampleBtn = document.createElement('button')
  loadSampleBtn.id = 'empty-load-sample'
  loadSampleBtn.type = 'button'
  loadSampleBtn.className = 'btn btn-outline-secondary btn-sm'
  loadSampleBtn.innerHTML = '<i class="bi bi-diagram-3" aria-hidden="true"></i> Load sample'
  loadSampleBtn.addEventListener('click', () => {
    void editor.importGraphJson(exportGraphJson(sampleGraph))
  })
  emptyActions.appendChild(loadSampleBtn)
}

markdownModal = new TaskMarkdownModal({
  root,
  graph,
  title: 'Task graph',
  filename: 'task-graph.md',
})
markdownModal.mount()
