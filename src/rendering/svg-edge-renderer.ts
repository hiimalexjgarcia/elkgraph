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

  updateEdgeRoutes(svg, routes, width, height, getEdgeLabel)
  return svg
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

      const hit = ensurePath(existingHits, hitLayer, key, id, index, hitPathClass)
      hit.setAttribute('aria-hidden', 'true')
      hit.setAttribute('d', d)

      const line = ensurePath(existingLines, lineLayer, key, id, index, linePathClass)
      line.setAttribute('role', 'button')
      line.setAttribute('tabindex', '0')
      const edgeLabel = getEdgeLabel ? getEdgeLabel(id) : `Connection ${id}`
      line.setAttribute('aria-label', `${edgeLabel}; activate for options`)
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