// "Couple heart" charm: one heart split down the middle by a zigzag crack into a left and a
// right half. Each half has its own key-ring loop on its outer top edge. Write two names with
// an "&" between them and the first goes on the left half, the second on the right half; the
// halves are then separate pieces (a small gap along the crack) so each person keeps one.
// A single name without "&" is written across the whole heart and the halves stay fused.
// Own geometry written for this project; same helpers and result shape as circleName.js.
//
// Three colours: base = left half, accent = right half, relief = the names.

import { MANIFOLD_SCALE, asMesh, finiteBounds, validateMesh } from '../../customiser/geometry/build/manifoldUtils.js'
import { fontDefinition } from '../../customiser/geometry/fonts/catalog.js'
import { loadFont } from '../../customiser/geometry/fonts/fontLoader.js'
import { DEFAULT_GEOMETRY_CONSTRAINTS, DEFAULT_PRINT_PROFILE, keyringMetrics } from '../../customiser/geometry/model/types.js'
import { flattenText, hasRequiredGlyphs } from '../../customiser/geometry/textOutline.js'
import { toSection } from './initialDisc.js'

export const HEART_NAME_TEMPLATE_ID = 'heart-name'

const DEFAULTS = { discDiameterMm: 55, baseThicknessMm: 2.4, reliefDepthMm: 1, holeDiameterMm: 4 }
const MAX_NAME_LENGTH = 20
const MIN_WIDTH_MM = 40
const MAX_WIDTH_MM = 70
const MIN_LETTER_MM = 3.4
const SPLIT_GAP_MM = 0.5 // clearance along the crack when the halves are separate pieces
const EDGE_INSET_MM = 2.2 // clear space between a name and the edge of its half
const CRACK_TEETH = 7

const APPEARANCE = {
  base: { name: 'Left half', color: '#E53935' },
  relief: { name: 'Names', color: '#FFFFFF' },
  accent: { name: 'Right half', color: '#F06292' },
}

const EMPTY_MESH = () => ({ positions: new Float32Array(), indices: new Uint32Array() })

function fail(issues, code, message) {
  issues.push({ severity: 'error', code, message })
  return {
    result: {
      generationId: 0,
      baseMesh: EMPTY_MESH(),
      reliefMesh: EMPTY_MESH(),
      accentMesh: EMPTY_MESH(),
      dimensions: { widthMm: 0, heightMm: 0, thicknessMm: 0, centerMm: [0, 0, 0] },
      issues,
      printable: false,
      appearance: APPEARANCE,
      constraints: DEFAULT_GEOMETRY_CONSTRAINTS,
      printProfile: DEFAULT_PRINT_PROFILE,
      baseShading: 'creased',
      solidCount: 0,
      parts: [],
      validation: { mesh: 'failed', connectivity: 'connected', manufacturing: 'software-checked', physical: 'unverified' },
    },
    exportMesh: undefined,
  }
}

function safeDelete(item) {
  try {
    item?.delete()
  } catch {
    // already freed
  }
}

function counterClockwise(points) {
  let area = 0
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length]
    area += p[0] * q[1] - q[0] * p[1]
  })
  return area < 0 ? [...points].reverse() : points
}

/** Heart outline in micrometres, centred on its bounding box, `widthMm` wide, symmetric. */
export function heartPolygon(widthMm) {
  const steps = 720
  const raw = []
  for (let i = 0; i < steps; i += 1) {
    const t = (i / steps) * Math.PI * 2
    raw.push([16 * Math.sin(t) ** 3, 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)])
  }
  let minY = Infinity
  let maxY = -Infinity
  raw.forEach(([, y]) => {
    minY = Math.min(minY, y)
    maxY = Math.max(maxY, y)
  })
  const k = (widthMm * MANIFOLD_SCALE) / 32
  const cy = (minY + maxY) / 2
  return counterClockwise(raw.map(([x, y]) => [Math.round(x * k), Math.round((y - cy) * k)]))
}

/** Horizontal extent [min,max] of a section's polygons at height y (outermost crossings). */
function widthAt(polygons, y) {
  let lo = Infinity
  let hi = -Infinity
  for (const poly of polygons) {
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i]
      const [xj, yj] = poly[j]
      if (yi > y !== yj > y) {
        const x = xi + ((y - yi) * (xj - xi)) / (yj - yi)
        lo = Math.min(lo, x)
        hi = Math.max(hi, x)
      }
    }
  }
  return hi > lo ? [lo, hi] : undefined
}

/** Zigzag crack from above the top notch to below the tip, as the two big regions either side of it. */
function crackRegions(wasm, hb, widthMm) {
  const top = hb.max[1] + 2 * MANIFOLD_SCALE
  const bottom = hb.min[1] - 2 * MANIFOLD_SCALE
  const amplitude = widthMm * 0.045 * MANIFOLD_SCALE
  const line = []
  for (let i = 0; i <= CRACK_TEETH; i += 1) {
    const y = top + ((bottom - top) * i) / CRACK_TEETH
    const x = i === 0 || i === CRACK_TEETH ? 0 : i % 2 === 1 ? amplitude : -amplitude
    line.push([Math.round(x), Math.round(y)])
  }
  const far = widthMm * MANIFOLD_SCALE
  const left = counterClockwise([[-far, top], ...line, [-far, bottom]])
  const right = counterClockwise([[far, top], ...line, [far, bottom]])
  return { left: wasm.CrossSection.ofPolygons([left], 'EvenOdd'), right: wasm.CrossSection.ofPolygons([right], 'EvenOdd') }
}

/** Ring loop on the outer upper edge of one half (`side` -1 left, +1 right): the loop section and its hole. */
function ringTab(wasm, halfSection, side, holeDiameterMm) {
  const keyring = keyringMetrics(holeDiameterMm)
  const holeR = (holeDiameterMm * MANIFOLD_SCALE) / 2
  const outerR = holeR + keyring.wallMm * MANIFOLD_SCALE
  let best
  for (const poly of halfSection.toPolygons()) {
    for (const [x, y] of poly) {
      const score = side * x * 0.9 + y
      if (!best || score > best.score) best = { x, y, score }
    }
  }
  // push the loop slightly outwards from the rim point so the hole sits mostly off the heart
  const inv = Math.SQRT1_2
  const cx = best.x + side * inv * outerR * 0.1
  const cy = best.y + inv * outerR * 0.1
  return {
    outer: wasm.CrossSection.circle(outerR, 96).translate([cx, cy]),
    hole: wasm.CrossSection.circle(holeR, 96).translate([cx, cy]),
    keepOut: wasm.CrossSection.circle(outerR + 0.8 * MANIFOLD_SCALE, 96).translate([cx, cy]),
  }
}

/**
 * Largest placement of `rawName` (a section centred on the origin) that fits inside `room`, trying
 * decreasing sizes and heights around `preferredY`. Returns the placed section (caller owns it).
 */
function fitName(room, rawName, nameW, nameH, maxLetterUm, maxWidthUm, preferredY, spreadUm) {
  const roomPolys = room.toPolygons()
  const nameArea = rawName.area()
  const maxScale = Math.min(maxLetterUm / nameH, maxWidthUm / nameW)
  const offsets = []
  for (let dy = -spreadUm; dy <= spreadUm * 1.0001; dy += spreadUm / 7) offsets.push(preferredY + dy)
  offsets.sort((a, b) => Math.abs(a - preferredY) - Math.abs(b - preferredY))
  for (let scale = maxScale; scale * nameH >= MIN_LETTER_MM * MANIFOLD_SCALE; scale *= 0.96) {
    const scaled = rawName.scale([scale, scale])
    const halfW = (nameW * scale) / 2
    for (const y of offsets) {
      const span = widthAt(roomPolys, y)
      if (!span || span[1] - span[0] < halfW * 2) continue
      const placed = scaled.translate([(span[0] + span[1]) / 2, y])
      const outside = placed.subtract(room)
      const clipped = outside.area()
      outside.delete()
      if (clipped < nameArea * scale * scale * 0.002) {
        scaled.delete()
        return { section: placed, letterMm: (nameH * scale) / MANIFOLD_SCALE }
      }
      placed.delete()
    }
    scaled.delete()
  }
  return undefined
}

/**
 * @param {import('manifold-3d').ManifoldToplevel} wasm
 * @param {object} input  engine params; `discDiameterMm` is the overall heart width. "Mia & Leo" splits the
 *   names between the halves (separate pieces); a single name is written across the whole heart (fused).
 * @param {boolean} includeExport
 * @param {object} [fontOverride] name font definition (with data) instead of loading by id
 */
export async function buildHeartName(wasm, input, includeExport = false, fontOverride) {
  const started = performance.now()
  const issues = []
  const text = String(input.text ?? '').normalize('NFC').trim().replace(/\s+/g, ' ')
  if (!text) return fail(issues, 'empty-text', 'Enter a name to write on the heart.')
  if ([...text].length > MAX_NAME_LENGTH) return fail(issues, 'text-too-long', `Shorten the names to ${MAX_NAME_LENGTH} characters or fewer.`)

  const ampersand = text.indexOf('&')
  const leftName = ampersand >= 0 ? text.slice(0, ampersand).trim() : ''
  const rightName = ampersand >= 0 ? text.slice(ampersand + 1).trim() : ''
  const split = Boolean(leftName && rightName)
  const wholeName = split ? '' : text.replace(/&/g, '').replace(/\s+/g, ' ').trim()
  if (!split && !wholeName) return fail(issues, 'empty-text', 'Enter a name to write on the heart.')

  const widthRaw = Number.isFinite(input.discDiameterMm) ? input.discDiameterMm : DEFAULTS.discDiameterMm
  const widthMm = Math.min(MAX_WIDTH_MM, Math.max(MIN_WIDTH_MM, widthRaw))
  const baseThicknessMm = Number.isFinite(input.baseThicknessMm) ? input.baseThicknessMm : DEFAULTS.baseThicknessMm
  const reliefDepthMm = Number.isFinite(input.reliefDepthMm) ? input.reliefDepthMm : DEFAULTS.reliefDepthMm
  const holeDiameterMm = Number.isFinite(input.holeDiameterMm) ? Math.min(input.holeDiameterMm, 4.5) : DEFAULTS.holeDiameterMm

  const nameDefinition = fontOverride ?? fontDefinition(input.fontId)
  let nameFont
  try {
    nameFont = await loadFont(nameDefinition)
  } catch {
    return fail(issues, 'font-load', 'Could not load the selected font.')
  }
  const missing = hasRequiredGlyphs(nameFont, split ? leftName + rightName : wholeName)
  if (missing) return fail(issues, 'missing-glyph', `The ${nameDefinition.name} font does not contain "${missing}".`)

  const outlineOf = (name) => flattenText(nameFont, name, widthMm * 0.16, 0.4)
  const outlines = split ? [outlineOf(leftName), outlineOf(rightName)] : [outlineOf(wholeName)]
  if (outlines.some((outline) => !outline.polygons.length)) return fail(issues, 'empty-outline', 'This name does not produce a usable outline.')

  const owned = []
  const keep = (item) => {
    owned.push(item)
    return item
  }
  try {
    // --- heart with softened tip and notch, then cut along the crack ---
    const sharp = keep(wasm.CrossSection.ofPolygons([heartPolygon(widthMm)], 'EvenOdd'))
    const r = 0.9 * MANIFOLD_SCALE
    const eroded = keep(sharp.offset(-r, 'Round', 2, 48))
    const opened = keep(eroded.offset(r, 'Round', 2, 48))
    const grown = keep(opened.offset(r, 'Round', 2, 48))
    const heart = keep(grown.offset(-r, 'Round', 2, 48))
    const hb = heart.bounds()
    const heightUm = hb.max[1] - hb.min[1]

    const regions = crackRegions(wasm, hb, widthMm)
    keep(regions.left)
    keep(regions.right)
    const leftRaw = keep(heart.intersect(regions.left))
    const rightRaw = keep(heart.intersect(regions.right))
    let leftHalf = leftRaw
    let rightHalf = rightRaw
    if (split) {
      const gap = (SPLIT_GAP_MM / 2) * MANIFOLD_SCALE
      leftHalf = keep(leftRaw.subtract(keep(rightRaw.offset(gap, 'Round', 2, 24))))
      rightHalf = keep(rightRaw.subtract(keep(leftRaw.offset(gap, 'Round', 2, 24))))
    }

    // --- ring loops ---
    const tabLeft = ringTab(wasm, leftHalf, -1, holeDiameterMm)
    const tabRight = ringTab(wasm, rightHalf, 1, holeDiameterMm)
    ;[tabLeft, tabRight].forEach((tab) => Object.values(tab).forEach(keep))
    const leftBodySection = keep(keep(leftHalf.add(tabLeft.outer)).subtract(tabLeft.hole))
    const rightBodySection = keep(keep(rightHalf.add(tabRight.outer)).subtract(tabRight.hole))

    // --- names ---
    const insetUm = EDGE_INSET_MM * MANIFOLD_SCALE
    const placeIn = (room, outline, maxLetterUm, maxWidthUm, preferredY, spreadUm) => {
      const raw = keep(toSection(wasm, outline))
      const nb = raw.bounds()
      const nameW = nb.max[0] - nb.min[0]
      const nameH = nb.max[1] - nb.min[1]
      const centred = keep(raw.translate([-(nb.min[0] + nb.max[0]) / 2, -(nb.min[1] + nb.max[1]) / 2]))
      const fitted = fitName(room, centred, nameW, nameH, maxLetterUm, maxWidthUm, preferredY, spreadUm)
      if (fitted) keep(fitted.section)
      return fitted
    }
    const preferredY = heightUm * 0.05
    let nameSection
    let letterMm = 0
    if (split) {
      const roomLeft = keep(keep(leftHalf.offset(-insetUm, 'Round', 2, 48)).subtract(tabLeft.keepOut))
      const roomRight = keep(keep(rightHalf.offset(-insetUm, 'Round', 2, 48)).subtract(tabRight.keepOut))
      const capUm = widthMm * 0.14 * MANIFOLD_SCALE
      let placedLeft = placeIn(roomLeft, outlines[0], capUm, widthMm * 0.42 * MANIFOLD_SCALE, preferredY, heightUm * 0.14)
      let placedRight = placeIn(roomRight, outlines[1], capUm, widthMm * 0.42 * MANIFOLD_SCALE, preferredY, heightUm * 0.14)
      if (!placedLeft || !placedRight) return fail(issues, 'text-too-long', 'A name is too long for its half of the heart. Shorten it or choose a larger heart.')
      // both names share one letter height so the pair looks even
      const shared = Math.min(placedLeft.letterMm, placedRight.letterMm) * MANIFOLD_SCALE
      if (Math.abs(placedLeft.letterMm - placedRight.letterMm) > 0.05) {
        placedLeft = placeIn(roomLeft, outlines[0], shared, widthMm * 0.42 * MANIFOLD_SCALE, preferredY, heightUm * 0.14) ?? placedLeft
        placedRight = placeIn(roomRight, outlines[1], shared, widthMm * 0.42 * MANIFOLD_SCALE, preferredY, heightUm * 0.14) ?? placedRight
      }
      nameSection = keep(placedLeft.section.add(placedRight.section))
      letterMm = Math.min(placedLeft.letterMm, placedRight.letterMm)
    } else {
      const room = keep(keep(heart.offset(-insetUm, 'Round', 2, 96)).subtract(keep(tabLeft.keepOut.add(tabRight.keepOut))))
      const placed = placeIn(room, outlines[0], widthMm * 0.15 * MANIFOLD_SCALE, widthMm * 0.9 * MANIFOLD_SCALE, preferredY, heightUm * 0.14)
      if (!placed) return fail(issues, 'text-too-long', 'The name is too long for this heart. Shorten it or choose a larger heart.')
      nameSection = placed.section
      letterMm = placed.letterMm
    }

    // --- solids ---
    const thicknessUm = Math.round(baseThicknessMm * MANIFOLD_SCALE)
    const leftBody = keep(leftBodySection.extrude(thicknessUm))
    const rightBody = keep(rightBodySection.extrude(thicknessUm))
    const nameSolid = keep(keep(nameSection.extrude(Math.round((reliefDepthMm + 0.15) * MANIFOLD_SCALE))).translate([0, 0, thicknessUm - 150]))
    const baseSolid = keep(leftBody.subtract(nameSolid))
    const accentSolid = keep(rightBody.subtract(nameSolid))
    const model = keep(keep(leftBody.add(rightBody)).add(nameSolid))

    const bounds = model.boundingBox()
    const baseMesh = asMesh(baseSolid)
    const accentMesh = asMesh(accentSolid)
    const reliefMesh = asMesh(nameSolid)
    const exportMesh = includeExport ? asMesh(model) : undefined
    const components = model.decompose()
    const solidCount = components.filter((component) => component.volume() > 0).length
    components.forEach((component) => component.delete())

    // two separate halves are the point of the couple heart, so two pieces is the expected count there
    const connected = solidCount === (split ? 2 : 1)
    let printable = model.status() === 'NoError' && finiteBounds(bounds) && validateMesh(baseMesh) && validateMesh(accentMesh) && validateMesh(reliefMesh)
    if (!connected) {
      issues.push({ severity: 'error', code: 'disconnected', message: 'Part of the lettering is not attached to the heart. Try shorter names or a larger heart.' })
      printable = false
    }
    if (nameSection.isEmpty()) {
      issues.push({ severity: 'error', code: 'empty-outline', message: 'The lettering does not fit on the heart.' })
      printable = false
    }

    const result = {
      generationId: 0,
      baseMesh,
      reliefMesh,
      accentMesh,
      dimensions: {
        widthMm: (bounds.max[0] - bounds.min[0]) / MANIFOLD_SCALE,
        heightMm: (bounds.max[1] - bounds.min[1]) / MANIFOLD_SCALE,
        thicknessMm: (bounds.max[2] - bounds.min[2]) / MANIFOLD_SCALE,
        centerMm: [
          (bounds.max[0] + bounds.min[0]) / (MANIFOLD_SCALE * 2),
          (bounds.max[1] + bounds.min[1]) / (MANIFOLD_SCALE * 2),
          (bounds.max[2] + bounds.min[2]) / (MANIFOLD_SCALE * 2),
        ],
      },
      issues,
      printable,
      appearance: APPEARANCE,
      constraints: DEFAULT_GEOMETRY_CONSTRAINTS,
      printProfile: DEFAULT_PRINT_PROFILE,
      baseShading: 'creased',
      solidCount,
      letterHeightMm: letterMm,
      accentIsBody: true,
      parts: [
        { id: 'base', name: APPEARANCE.base.name, role: 'base', mesh: baseMesh },
        { id: 'relief', name: APPEARANCE.relief.name, role: 'relief', mesh: reliefMesh },
        { id: 'accent', name: APPEARANCE.accent.name, role: 'base', mesh: accentMesh },
      ],
      validation: { mesh: 'passed', connectivity: connected ? 'connected' : 'separate-parts', manufacturing: 'software-checked', physical: 'unverified' },
      timings: { generationMs: performance.now() - started },
    }
    return { result, exportMesh }
  } finally {
    owned.forEach(safeDelete)
  }
}
