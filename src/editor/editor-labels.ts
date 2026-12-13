import type { ClipboardSummary } from './clipboard'

export interface GraphEditorLabels {
  /** Singular noun for nodes, e.g. `"node"` (default) or `"task"`. */
  item?: string
  /** Plural noun for nodes, defaults to `${item}s`. */
  items?: string
  /** Workspace display name, e.g. `"Graph"` (default) or `"Task graph"`. */
  graphName?: string
  /** Optional domain-specific tip prepended to the shortcuts hint line. */
  shortcutsTip?: string
  /** Empty-state heading (defaults to `No ${items} yet.`). */
  emptyMessage?: string
}

export interface ResolvedEditorLabels {
  item: string
  items: string
  itemCapitalized: string
  graphName: string
}

export function capitalize(value: string): string {
  return value.length === 0 ? value : `${value[0].toUpperCase()}${value.slice(1)}`
}

export function resolveEditorLabels(labels?: GraphEditorLabels): ResolvedEditorLabels {
  const item = labels?.item?.trim() || 'node'
  const items = labels?.items?.trim() || `${item}s`
  const graphName = labels?.graphName?.trim() || 'Graph'
  return {
    item,
    items,
    itemCapitalized: capitalize(item) || 'Node',
    graphName,
  }
}

export function truncateLabel(label: string, maxLength = 22): string {
  return label.length > maxLength ? `${label.slice(0, maxLength - 1)}…` : label
}

export function formatClipboardTarget(
  summary: ClipboardSummary | undefined,
  labels: ResolvedEditorLabels,
): string {
  if (!summary) {
    return labels.item
  }
  return summary.count === 1
    ? `"${truncateLabel(summary.firstLabel)}"`
    : `${summary.count} ${labels.items}`
}

export function formatClipboardStatus(
  summary: ClipboardSummary,
  labels: ResolvedEditorLabels,
): string {
  const prefix = summary.kind === 'cut' ? 'Cut' : 'Copied'
  return summary.count === 1
    ? `${prefix}: "${truncateLabel(summary.firstLabel)}"`
    : `${prefix}: ${summary.count} ${labels.items}`
}
