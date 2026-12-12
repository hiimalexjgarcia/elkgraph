import type { LayoutAlgorithm, LayoutDirection } from '../layout/elk-layout'

export const LAYOUT_DIRECTION_STORAGE_KEY = 'graph-layout-direction'
export const LAYOUT_ALGORITHM_STORAGE_KEY = 'graph-layout-algorithm'

export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

const layoutDirections = new Set<LayoutDirection>(['DOWN', 'RIGHT', 'UP', 'LEFT'])
const layoutAlgorithms = new Set<LayoutAlgorithm>(['layered', 'stress', 'force', 'radial', 'mrtree', 'box'])

export function resolveStorage(storage?: StorageLike): StorageLike | undefined {
  if (storage !== undefined) {
    return storage
  }
  try {
    return typeof globalThis.localStorage !== 'undefined' ? globalThis.localStorage : undefined
  } catch {
    return undefined
  }
}

function readStoredValue<T extends string>(
  key: string,
  allowed: ReadonlySet<T>,
  storage?: StorageLike,
): T | undefined {
  const target = resolveStorage(storage)
  if (!target) {
    return undefined
  }
  try {
    const value = target.getItem(key)
    return value !== null && allowed.has(value as T) ? (value as T) : undefined
  } catch {
    return undefined
  }
}

function writeStoredValue(key: string, value: string, storage?: StorageLike): void {
  const target = resolveStorage(storage)
  if (!target) {
    return
  }
  try {
    target.setItem(key, value)
  } catch {
    // Ignore restricted or full storage.
  }
}

/** Read a validated layout direction preference from storage. */
export function readStoredLayoutDirection(storage?: StorageLike): LayoutDirection | undefined {
  return readStoredValue(LAYOUT_DIRECTION_STORAGE_KEY, layoutDirections, storage)
}

/** Persist the layout direction preference to storage. */
export function writeStoredLayoutDirection(direction: LayoutDirection, storage?: StorageLike): void {
  writeStoredValue(LAYOUT_DIRECTION_STORAGE_KEY, direction, storage)
}

/** Read a validated layout algorithm preference from storage. */
export function readStoredLayoutAlgorithm(storage?: StorageLike): LayoutAlgorithm | undefined {
  return readStoredValue(LAYOUT_ALGORITHM_STORAGE_KEY, layoutAlgorithms, storage)
}

/** Persist the layout algorithm preference to storage. */
export function writeStoredLayoutAlgorithm(algorithm: LayoutAlgorithm, storage?: StorageLike): void {
  writeStoredValue(LAYOUT_ALGORITHM_STORAGE_KEY, algorithm, storage)
}
