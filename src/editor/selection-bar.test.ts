import { describe, expect, it } from 'vitest'
import {
  computeSelectionBarState,
  type SelectionBarAction,
  type SelectionBarState,
} from './selection-bar'

const baseState: SelectionBarState = {
  hasClipboard: false,
  editingLabel: false,
}

function visibleActions(state: SelectionBarState): SelectionBarAction[] {
  const { buttons } = computeSelectionBarState(state)
  return (Object.keys(buttons) as SelectionBarAction[]).filter((action) => buttons[action].visible)
}

describe('computeSelectionBarState', () => {
  it('stays hidden when idle (no selection and no clipboard)', () => {
    expect(computeSelectionBarState(baseState).visible).toBe(false)
  })

  it('shows single-node actions and hides paste when clipboard is empty', () => {
    const state: SelectionBarState = {
      ...baseState,
      selectionType: 'node',
    }
    const view = computeSelectionBarState(state)

    expect(view.visible).toBe(true)
    expect(visibleActions(state)).toEqual([
      'edit',
      'connect',
      'copy',
      'cut',
      'duplicate',
      'delete',
    ])
    expect(view.buttons.connect).toMatchObject({ pressed: false, label: 'Connect' })
    expect(view.buttons.details.visible).toBe(false)
    expect(view.buttons.paste.visible).toBe(false)
    expect(view.buttons.delete.label).toBe('Delete')
  })

  it('shows details, pressed connect, and paste when enabled on a single node', () => {
    const state: SelectionBarState = {
      ...baseState,
      selectionType: 'node',
      isConnectMode: true,
      canInspectDetails: true,
      hasClipboard: true,
      clipboardSummary: '"Build"',
    }
    const view = computeSelectionBarState(state)

    expect(visibleActions(state)).toEqual([
      'edit',
      'connect',
      'details',
      'copy',
      'cut',
      'duplicate',
      'paste',
      'delete',
    ])
    expect(view.buttons.connect).toMatchObject({ pressed: true, label: 'Cancel connect' })
    expect(view.buttons.paste).toMatchObject({ disabled: false, label: 'Paste "Build"' })
  })

  it('shows edge actions and gates paste on clipboard content', () => {
    const withoutClipboard: SelectionBarState = {
      ...baseState,
      selectionType: 'edge',
    }
    expect(computeSelectionBarState(withoutClipboard).visible).toBe(true)
    expect(visibleActions(withoutClipboard)).toEqual(['insert', 'delete'])
    expect(computeSelectionBarState(withoutClipboard).buttons.delete.label).toBe('Delete edge')

    const withClipboard: SelectionBarState = {
      ...withoutClipboard,
      hasClipboard: true,
      clipboardSummary: '"Build"',
    }
    expect(visibleActions(withClipboard)).toEqual(['insert', 'paste', 'delete'])
    expect(computeSelectionBarState(withClipboard).buttons.paste.label).toBe('Paste "Build" on edge')
  })

  it('hides edit, connect, and details for multi-node selection and displays count on delete', () => {
    const state: SelectionBarState = {
      ...baseState,
      selectionType: 'node',
      selectedNodeCount: 3,
      hasClipboard: true,
      clipboardSummary: '"Build"',
      canInspectDetails: true,
    }
    const view = computeSelectionBarState(state)

    expect(visibleActions(state)).toEqual(['copy', 'cut', 'duplicate', 'paste', 'delete'])
    expect(view.buttons.delete.label).toBe('Delete 3 items')
  })

  it('collapses to paste and clear-clipboard when nothing is selected with clipboard content', () => {
    const state: SelectionBarState = {
      ...baseState,
      hasClipboard: true,
      clipboardKind: 'cut',
      clipboardSummary: '2 nodes',
    }
    const view = computeSelectionBarState(state)

    expect(view.visible).toBe(true)
    expect(visibleActions(state)).toEqual(['paste', 'clear-clipboard'])
    expect(view.buttons.paste.label).toBe('Paste 2 nodes')
  })

  it('hides the bar while editing a node label regardless of selection or clipboard', () => {
    const view = computeSelectionBarState({
      selectionType: 'node',
      isConnectMode: true,
      canInspectDetails: true,
      hasClipboard: true,
      editingLabel: true,
    })

    expect(view.visible).toBe(false)
  })
})
