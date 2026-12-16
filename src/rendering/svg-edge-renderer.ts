import type { Point } from '../graph/graph'
import type { EdgeRoute } from '../layout/elk-layout'
import { buildSectionPath, computeEdgeCrossings } from './edge-intersections'

const svgNamespace = 'http://www.w3.org/2000/svg'
const edgeArrowId = 'graph-edge-arrow'
const hitLayerClass = 'graph-edge-hits'
const lineLayerClass = 'graph-edge-lines'
const hitPathClass = 'graph-edge-hit'
const linePathClass = 'graph-edge-line'

export function renderEdgeRoutes(
  routes: EdgeRoute[],
  width: number,
  height: number,
  getEdgeLabel?: (edgeId: string) => string,
): SVGSVGElement {
  const svg = document.createElementNS(svgNamespace, 'svg')
  svg.classList.add('graph-edges')
  svg.setAttribute('role', 'group')
  svg.setAttribute('aria-label', 'Graph connections')
  svg.setAttribute('width', `${width}`)
  svg.setAttribute('height', `${height}`)
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`)

  const definitions = document.createElementNS(svgNamespace, 'defs')
  const arrow = document.createElementNS(svgNamespace, 'marker')
  arrow.id = edgeArrowId
  arrow.setAttribute('viewBox', '0 0 10 10')
  arrow.setAttribute('refX', '9')
  arrow.setAttribute('refY', '5')
  arrow.setAttribute('markerWidth', '8')
  arrow.setAttribute('markerHeight', '8')
  arrow.setAttribute('orient', 'auto')
  const arrowHead = document.createElementNS(svgNamespace, 'path')
  arrowHead.setAttribute('d', 'M 0 0 L 10 5 L 0 10 z')
  arrow.appendChild(arrowHead)
  definitions.appendChild(arrow)
  svg.appendChild(definitions)

  // Wide transparent hit paths sit below the visible lines so taps near an
  // edge register without making the visible stroke look heavy.
  svg.appendChild(createLayer(hitLayerClass))
  svg.appendChild(createLayer(lineLayerClass))

  svg.addEventListener('focusin', (event) => {
    const target = event.target
    if (!(target instanceof SVGPathElement) || !target.classList.contains(hitPathClass)) {
      return
    }
    const edgeId = target.dataset.edgeId
    if (!edgeId) {
      return
    }
    toggleEdgeFocusClass(svg, edgeId, true)
  })
  svg.addEventListener('focusout', (event) => {
    const target = event.target
    if (!(target instanceof SVGPathElement) || !target.classList.contains(hitPathClass)) {
      return
    }
    const edgeId = target.dataset.edgeId
    if (!edgeId) {
      return
    }
    toggleEdgeFocusClass(svg, edgeId, false)
  })

  updateEdgeRoutes(svg, routes, width, height, getEdgeLabel)
  return svg
}

function toggleEdgeFocusClass(svg: SVGSVGElement, edgeId: string, focused: boolean): void {
  svg.querySelectorAll<SVGPathElement>(`path.${linePathClass}[data-edge-id]`).forEach((line) => {
    if (line.dataset.edgeId === edgeId) {
      line.classList.toggle('graph-edge-focused', focused)
    }
  })
}

function buildHitPath(points: Point[], fallbackPath: string, hasCrossings: boolean): string {
  if (hasCrossings || points.length < 2) {
    return fallbackPath
  }
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const point of points) {
    if (point.x < minX) minX = point.x
    if (point.x > maxX) maxX = point.x
    if (point.y < minY) minY = point.y
    if (point.y > maxY) maxY = point.y
  }
  const halfWidth = 8
  if (maxX - minX < 1e-3) {
    const x = (minX + maxX) / 2
    return `M ${x - halfWidth} ${minY} L ${x + halfWidth} ${minY} L ${x + halfWidth} ${maxY} L ${x - halfWidth} ${maxY} Z`
  }
  if (maxY - minY < 1e-3) {
    const y = (minY + maxY) / 2
    return `M ${minX} ${y - halfWidth} L ${maxX} ${y - halfWidth} L ${maxX} ${y + halfWidth} L ${minX} ${y + halfWidth} Z`
  }
  return fallbackPath
}

export function updateEdgeRoutes(
  svg: SVGSVGElement,
  routes: EdgeRoute[],
  width: number,
  height: number,
  getEdgeLabel?: (edgeId: string) => string,
): void {
  svg.setAttribute('width', `${width}`)
  svg.setAttribute('height', `${height}`)
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`)

  const hitLayer = ensureLayer(svg, hitLayerClass)
  const lineLayer = ensureLayer(svg, lineLayerClass)
  const existingHits = collectPaths(hitLayer, hitPathClass)
  const existingLines = collectPaths(lineLayer, linePathClass)
  const updatedKeys = new Set<string>()
  const crossings = computeEdgeCrossings(routes)

  routes.forEach(({ id, sections }) => {
    const edgeCrossings = crossings.get(id) ?? []
    sections.forEach((points, index) => {
      if (points.length < 2) {
        return
      }

      const key = pathKey(id, index)
      updatedKeys.add(key)
      const sectionCrossings = edgeCrossings.filter((crossing) => crossing.sectionIndex === index)
      const d = buildSectionPath(points, sectionCrossings)
      const hitD = buildHitPath(points, d, sectionCrossings.length > 0)
      const edgeLabel = getEdgeLabel ? getEdgeLabel(id) : `Connection ${id}`

      const hit = ensurePath(existingHits, hitLayer, key, id, index, hitPathClass)
      hit.removeAttribute('aria-hidden')
      hit.setAttribute('role', 'button')
      hit.setAttribute('tabindex', '0')
      hit.setAttribute('aria-label', `${edgeLabel}; activate for options`)
      hit.setAttribute('d', hitD)

      const line = ensurePath(existingLines, lineLayer, key, id, index, linePathClass)
      line.setAttribute('aria-hidden', 'true')
      line.removeAttribute('role')
      line.removeAttribute('tabindex')
      line.removeAttribute('aria-label')
      line.setAttribute('d', d)
      if (index === sections.length - 1) {
        line.setAttribute('marker-end', `url(#${edgeArrowId})`)
      } else {
        line.removeAttribute('marker-end')
      }
    })
  })

  removeStalePaths(existingHits, updatedKeys)
  removeStalePaths(existingLines, updatedKeys)
}

/** Indexes the current path elements of a layer by their edge/section key. */
function collectPaths(layer: SVGGElement, className: string): Map<string, SVGPathElement> {
  return new Map(
    Array.from(layer.querySelectorAll<SVGPathElement>(`path.${className}[data-edge-id]`))
      .map((path) => [pathKey(path.dataset.edgeId!, Number(path.dataset.sectionIndex)), path]),
  )
}

/** Returns the path for a key, creating and appending it to `layer` if new. */
function ensurePath(
  paths: Map<string, SVGPathElement>,
  layer: SVGGElement,
  key: string,
  edgeId: string,
  sectionIndex: number,
  className: string,
): SVGPathElement {
  const existing = paths.get(key)
  if (existing) {
    return existing
  }

  const path = document.createElementNS(svgNamespace, 'path')
  path.classList.add(className)
  path.dataset.edgeId = edgeId
  path.dataset.sectionIndex = `${sectionIndex}`
  layer.appendChild(path)
  return path
}

function removeStalePaths(paths: Map<string, SVGPathElement>, updatedKeys: Set<string>): void {
  paths.forEach((path, key) => {
    if (!updatedKeys.has(key)) {
      path.remove()
    }
  })
}

function createLayer(className: string): SVGGElement {
  const layer = document.createElementNS(svgNamespace, 'g')
  layer.classList.add(className)
  return layer
}

function ensureLayer(svg: SVGSVGElement, className: string): SVGGElement {
  const existing = svg.querySelector<SVGGElement>(`:scope > .${className}`)
  if (existing) {
    return existing
  }
  const layer = createLayer(className)
  svg.appendChild(layer)
  return layer
}

function pathKey(edgeId: string, sectionIndex: number): string {
  return JSON.stringify([edgeId, sectionIndex])
}