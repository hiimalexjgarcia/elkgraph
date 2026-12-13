import type { Point } from './graph'

export const graphNodeWidth = 100
export const graphNodeHeight = 50

/** Top-left position for a node centred on `point`, clamped to the canvas origin. */
export function nodePositionFromCenter(point: Point): Point {
  return {
    x: Math.max(0, point.x - graphNodeWidth / 2),
    y: Math.max(0, point.y - graphNodeHeight / 2),
  }
}

/** Top-left position for a node centred on `point` without clamping to the origin. */
export function unclampedNodePositionFromCenter(point: Point): Point {
  return {
    x: point.x - graphNodeWidth / 2,
    y: point.y - graphNodeHeight / 2,
  }
}

/**
 * Find the first anchor near `preferred` where placing nodes at
 * `anchor + offset` does not overlap any `occupied` node position.
 */
export function findFreeFragmentPosition(
  occupied: readonly Point[],
  fragmentOffsets: readonly Point[],
  preferred: Point,
  gap = 20,
): Point {
  const stepX = graphNodeWidth + gap
  const stepY = graphNodeHeight + gap
  const offsets = fragmentOffsets.length > 0 ? fragmentOffsets : [{ x: 0, y: 0 }]

  const overlapsAny = (anchor: Point): boolean =>
    offsets.some((offset) => {
      const x = anchor.x + offset.x
      const y = anchor.y + offset.y
      return occupied.some((other) =>
        x < other.x + stepX
        && x + stepX > other.x
        && y < other.y + stepY
        && y + stepY > other.y,
      )
    })

  if (!overlapsAny(preferred)) {
    return preferred
  }

  for (let row = 0; row < 40; row += 1) {
    for (let col = 0; col < 8; col += 1) {
      const candidate = {
        x: preferred.x + col * stepX,
        y: preferred.y + row * stepY,
      }
      if (!overlapsAny(candidate)) {
        return candidate
      }
    }
  }

  return preferred
}

export function findFreeNodePosition(occupied: Point[], canvasWidth: number): Point {
  const gap = 20
  const padding = 16
  const columns = Math.max(1, Math.floor(((canvasWidth || 720) - padding * 2 + gap) / (graphNodeWidth + gap)))

  for (let index = 0; ; index += 1) {
    const position = {
      x: padding + (index % columns) * (graphNodeWidth + gap),
      y: padding + Math.floor(index / columns) * (graphNodeHeight + gap),
    }
    const overlaps = occupied.some((other) =>
      position.x < other.x + graphNodeWidth + gap
      && position.x + graphNodeWidth + gap > other.x
      && position.y < other.y + graphNodeHeight + gap
      && position.y + graphNodeHeight + gap > other.y,
    )
    if (!overlaps) {
      return position
    }
  }
}
