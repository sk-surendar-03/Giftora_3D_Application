// Outlines for the ornament, all in "slot space" (x right, y up, millimetres), centred on their
// bounding box, with the corners listed anticlockwise.

export type Pt = [number, number]

export type OutlineKind = 'round' | 'hexagon' | 'star' | 'heart'

export interface Bounds2 {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

export function boundsOf2(poly: Pt[]): Bounds2 {
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const [x, y] of poly) {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  return { minX, maxX, minY, maxY }
}

export function signedArea(poly: Pt[]): number {
  let sum = 0
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i]
    const [x1, y1] = poly[(i + 1) % poly.length]
    sum += x0 * y1 - x1 * y0
  }
  return sum / 2
}

function anticlockwise(poly: Pt[]): Pt[] {
  return signedArea(poly) < 0 ? [...poly].reverse() : poly
}

function centred(poly: Pt[]): Pt[] {
  const b = boundsOf2(poly)
  const cx = (b.minX + b.maxX) / 2
  const cy = (b.minY + b.maxY) / 2
  return poly.map(([x, y]) => [x - cx, y - cy] as Pt)
}

export function circleOutline(diameterMm: number): Pt[] {
  const r = diameterMm / 2
  const n = Math.max(64, Math.min(400, Math.round((Math.PI * diameterMm) / 0.8)))
  const out: Pt[] = []
  for (let k = 0; k < n; k++) {
    const a = (2 * Math.PI * k) / n
    out.push([r * Math.cos(a), r * Math.sin(a)])
  }
  return out
}

// Flat top and bottom; `sizeMm` is the distance across opposite corners.
export function hexagonOutline(sizeMm: number): Pt[] {
  const r = sizeMm / 2
  const out: Pt[] = []
  for (let k = 0; k < 6; k++) {
    const a = (Math.PI / 3) * k
    out.push([r * Math.cos(a), r * Math.sin(a)])
  }
  return centred(out)
}

// Five points, one straight up. Outer radius is half the size, the inner radius is 0.45 of it.
export const STAR_INNER_RATIO = 0.45
export function starOutline(sizeMm: number): Pt[] {
  const outer = sizeMm / 2
  const inner = outer * STAR_INNER_RATIO
  const out: Pt[] = []
  for (let k = 0; k < 10; k++) {
    const a = Math.PI / 2 + (Math.PI / 5) * k
    const r = k % 2 === 0 ? outer : inner
    out.push([r * Math.cos(a), r * Math.sin(a)])
  }
  return centred(out)
}

// The classic parametric heart, sampled at 60 equal steps and stretched to the requested width and
// height.
export function heartOutline(widthMm: number, heightMm: number): Pt[] {
  const raw: Pt[] = []
  const n = 60
  for (let k = 0; k < n; k++) {
    const t = (2 * Math.PI * k) / n
    raw.push([
      16 * Math.pow(Math.sin(t), 3),
      13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t),
    ])
  }
  const b = boundsOf2(raw)
  const sx = widthMm / (b.maxX - b.minX)
  const sy = heightMm / (b.maxY - b.minY)
  return centred(anticlockwise(raw.map(([x, y]) => [x * sx, y * sy] as Pt)))
}

export function outlineFor(kind: OutlineKind, sizeMm: number): Pt[] {
  switch (kind) {
    case 'hexagon':
      return anticlockwise(hexagonOutline(sizeMm))
    case 'star':
      return anticlockwise(starOutline(sizeMm))
    case 'heart':
      return heartOutline(sizeMm, 0.9 * sizeMm)
    default:
      return anticlockwise(circleOutline(sizeMm))
  }
}

// Even-odd test against one or more loops.
export function insideLoops(x: number, y: number, loops: Pt[][]): boolean {
  let inside = false
  for (const poly of loops) {
    const n = poly.length
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const [xi, yi] = poly[i]
      const [xj, yj] = poly[j]
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
    }
  }
  return inside
}

// Highest y of the outline along the vertical line at x, or null when the line misses the outline.
export function topEdgeAt(x: number, poly: Pt[]): number | null {
  let best: number | null = null
  const n = poly.length
  for (let i = 0; i < n; i++) {
    const [x0, y0] = poly[i]
    const [x1, y1] = poly[(i + 1) % n]
    if (x0 === x1) continue
    const lo = Math.min(x0, x1)
    const hi = Math.max(x0, x1)
    if (x < lo || x > hi) continue
    const y = y0 + ((y1 - y0) * (x - x0)) / (x1 - x0)
    if (best === null || y > best) best = y
  }
  return best
}

export interface TopEdgeSpan {
  highest: number // the highest point of the top edge across the loop's width
  lowest: number // the lowest point of the top edge across the loop's width
}

// Highest and lowest point of the outline's top edge across x in [-half, +half].
export function topEdgeSpan(poly: Pt[], half: number): TopEdgeSpan {
  let highest = -Infinity
  let lowest = Infinity
  const steps = Math.max(8, Math.ceil((2 * half) / 0.2))
  const xs: number[] = []
  for (let k = 0; k <= steps; k++) xs.push(-half + (2 * half * k) / steps)
  // The outline's own corners matter most (a star's tip, a heart's dip), so sample them exactly.
  for (const [x] of poly) if (x >= -half && x <= half) xs.push(x)
  xs.push(0)
  for (const x of xs) {
    const y = topEdgeAt(x, poly)
    if (y === null) continue
    if (y > highest) highest = y
    if (y < lowest) lowest = y
  }
  if (!Number.isFinite(highest)) {
    const b = boundsOf2(poly)
    return { highest: b.maxY, lowest: b.maxY }
  }
  return { highest, lowest }
}
