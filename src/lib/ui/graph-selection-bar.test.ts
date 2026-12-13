import { describe, expect, it } from 'vitest'
import {
  computeSelectionBarState,
  type SelectionBarAction,
  type SelectionBarState,
} from './graph-selection-bar'

const baseState: SelectionBarState = {
  canUndo: false,
  canRedo: false,
  hasClipboard: false,
  pendingAddNode: false,
  editingLabel: false,
}

function visibleActions(state: SelectionBarState): SelectionBarAction[] {
  const { buttons } = computeSelectionBarState(state)
  return (Object.keys(buttons) as SelectionBarAction[]).filter((action) => buttons[action].visible)
}

describe('computeSelectionBarState', () => {
  it('stays hidden in a clean idle state', () => {
    expect(computeSelectionBarState(baseState).visible).toBe(false)
  })

  it('shows node actions when a node is selected and disables paste when clipboard is empty', () => {
    const view = computeSelectionBarState({
      ...baseState,
      selectionType: 'node',
    })

    expect(view.visible).toBe(true)
    expect(visibleActions({ ...baseState, selectionType: 'node' })).toEqual([
      'undo',
      'redo',
      'edit',
      'copy',
      'cut',
      'paste',
      'delete',
    ])
    expect(view.buttons.paste.disabled).toBe(true)
    expect(view.buttons.paste.label).toBe('Paste')
    expect(view.buttons.undo.disabled).toBe(true)
    expect(view.buttons.redo.disabled).toBe(true)
    expect(view.buttons.delete.label).toBe('Delete')
  })

  it('enables paste and dynamic history labels when clipboard and history are populated', () => {
    const view = computeSelectionBarState({
      ...baseState,
      selectionType: 'node',
      hasClipboard: true,
      canUndo: true,
      canRedo: true,
      undoLabel: 'Delete node',
      redoLabel: 'Add node',
    })

    expect(view.buttons.paste.disabled).toBe(false)
    expect(view.buttons.undo).toMatchObject({ disabled: false, label: 'Undo delete node' })
    expect(view.buttons.redo).toMatchObject({ disabled: false, label: 'Redo add node' })
  })

  it('shows edge actions when an edge is selected and gates paste on clipboard content', () => {
    const withoutClipboard: SelectionBarState = {
      ...baseState,
      selectionType: 'edge',
    }
    const withoutView = computeSelectionBarState(withoutClipboard)

    expect(withoutView.visible).toBe(true)
    expect(visibleActions(withoutClipboard)).toEqual(['undo', 'redo', 'insert', 'delete'])
    expect(withoutView.buttons.delete.label).toBe('Delete edge')

    const withClipboard: SelectionBarState = {
      ...withoutClipboard,
      hasClipboard: true,
    }
    const withView = computeSelectionBarState(withClipboard)
    expect(visibleActions(withClipboard)).toEqual(['undo', 'redo', 'insert', 'paste', 'delete'])
    expect(withView.buttons.paste.label).toBe('Paste on edge')

    const summarizedEdge = computeSelectionBarState({
      ...withClipboard,
      clipboardSummary: '"Build"',
    })
    expect(summarizedEdge.buttons.paste.label).toBe('Paste "Build" on edge')
  })

  it('hides edit and shows multi-node count in delete label when multiple nodes are selected', () => {
    const view = computeSelectionBarState({
      ...baseState,
      selectionType: 'node',
      selectedNodeCount: 3,
      hasClipboard: true,
      clipboardSummary: '"Build"',
    })

    expect(view.buttons.edit.visible).toBe(false)
    expect(view.buttons.delete.label).toBe('Delete 3 items')
    expect(view.buttons.paste.label).toBe('Paste "Build"')
  })

  it('preserves undoCount, redoCount, and clipboardKind inputs cleanly on view state', () => {
    const view = computeSelectionBarState({
      ...baseState,
      canUndo: true,
      canRedo: true,
      undoCount: 4,
      redoCount: 2,
      undoLabel: 'Cut task',
      redoLabel: 'Paste task',
      hasClipboard: true,
      clipboardKind: 'cut',
      clipboardSummary: '"Build"',
    })

    expect(view.visible).toBe(true)
    expect(view.buttons.undo).toMatchObject({ disabled: false, label: 'Undo cut task' })
    expect(view.buttons.redo).toMatchObject({ disabled: false, label: 'Redo paste task' })
    expect(view.buttons.paste.label).toBe('Paste "Build"')
  })

  it('collapses to undo, redo, paste, and add when nothing is selected with clipboard content', () => {
    const state: SelectionBarState = {
      ...baseState,
      hasClipboard: true,
      clipboardSummary: '2 nodes',
    }

    const view = computeSelectionBarState(state)
    expect(view.visible).toBe(true)
    expect(visibleActions(state)).toEqual(['undo', 'redo', 'paste', 'add'])
    expect(view.buttons.paste.label).toBe('Paste 2 nodes')
  })

  it('shows only undo and redo when history exists with no selection or clipboard', () => {
    const state: SelectionBarState = {
      ...baseState,
      canUndo: true,
    }

    expect(computeSelectionBarState(state).visible).toBe(true)
    expect(visibleActions(state)).toEqual(['undo', 'redo'])
    expect(computeSelectionBarState({ ...baseState, canRedo: true }).visible).toBe(true)
  })

  it('shows the add action as pressed while node placement is active', () => {
    const state: SelectionBarState = {
      ...baseState,
      pendingAddNode: true,
    }
    const view = computeSelectionBarState(state)

    expect(view.visible).toBe(true)
    expect(visibleActions(state)).toEqual(['undo', 'redo', 'add'])
    expect(view.buttons.add).toMatchObject({
      visible: true,
      pressed: true,
      label: 'Cancel add',
    })
  })

  it('hides the bar while editing a node label regardless of selection, history, or clipboard', () => {
    const view = computeSelectionBarState({
      selectionType: 'node',
      canUndo: true,
      canRedo: true,
      undoLabel: 'Delete node',
      redoLabel: 'Add node',
      hasClipboard: true,
      pendingAddNode: true,
      editingLabel: true,
    })

    expect(view.visible).toBe(false)
  })
})
