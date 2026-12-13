import { TaskGraph } from '../task-graph'

export const sampleGraph = new TaskGraph(
  [
    { id: 'n1', label: 'Plan project', completed: true },
    { id: 'n2', label: 'Write spec', completed: false },
    { id: 'n3', label: 'Design UI', completed: false },
    { id: 'n4', label: 'Build app', completed: false },
    { id: 'n5', label: 'Set up CI', completed: false },
    { id: 'n6', label: 'Ship release', completed: false },
  ],
  [
    { id: 'e1', sourceNodeId: 'n1', targetNodeId: 'n2' },
    { id: 'e2', sourceNodeId: 'n1', targetNodeId: 'n3' },
    { id: 'e3', sourceNodeId: 'n1', targetNodeId: 'n5' },
    { id: 'e4', sourceNodeId: 'n2', targetNodeId: 'n4' },
    { id: 'e5', sourceNodeId: 'n3', targetNodeId: 'n4' },
    { id: 'e6', sourceNodeId: 'n4', targetNodeId: 'n6' },
    { id: 'e7', sourceNodeId: 'n5', targetNodeId: 'n6' },
  ],
)
