// "Heart name" charm: a smooth heart-shaped plate with a ring loop at the top
// notch and the name raised across it in a second colour (plus an optional thin
// raised rim line following the outline). Own geometry written for this project.
// Same helpers and result shape as initialDisc.js / buildKeychain.
//
// Two colours: base = heart (and loop), relief = name + rim line.

import { MANIFOLD_SCALE, asMesh, finiteBounds, partitionMaterialSolids, validateMesh } from '../../customiser/geometry/build/manifoldUtils.js'
import { fontDefinition } from '../../customiser/geometry/fonts/catalog.js'
import { loadFont } from '../../customiser/geometry/fonts/fontLoader.js'
import { DEFAULT_GEOMETRY_CONSTRAINTS, DEFAULT_PRINT_PROFILE, keyringMetrics } from '../../customiser/geometry/model/types.js'
import { NFC_POCKET_SIZES_MM } from '../../customiser/geometry/styles/styleBuilder.js'
import { flattenText, hasRequiredGlyphs } from '../../customiser/geometry/textOutline.js'
import { toSection } from './initialDisc.js'

export const HEART_NAME_TEMPLATE_ID = 'heart-name'

const DEFAULTS = { discDiameterMm: 55, baseThicknessMm: 2.4, reliefDepthMm: 1, holeDiameterMm: 5 }
const MAX_NAME_LENGTH = 14
const MIN_WIDTH_MM = 40
const MAX_WIDTH_MM = 70
const MIN_LETTER_MM = 3.4
const RIM_OUTER_MM = 1.2 // rim line sits this far inside the edge
const RIM_WIDTH_MM = 0.8
const NAME_GAP_MM = 0.8 // clear space between name and rim line
const NFC_CLEARANCE_MM = 0.4
const NFC_DEPTH_MM = 1
const NFC_WALL_MM = 1.2

const APPEARANCE = {
  base: { name: 'Heart', color: '#C2185B' },
  relief: { name: 'Name', color: '#F5F3EE' },
}

function fail(issues, code, message) {
  issues.push({ severity: 'error', code, message })
  return {
    result: {
      generationId: 0,
      baseMesh: { positions: new Float32Array(), indices: new Uint32Array() },
      reliefMesh: { positions: new Float32Array(), indices: new Uint32Array() },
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

/** Heart outline in micrometres, centred on its bounding box, `widthMm` wide, symmetric. */
function heartPolygon(widthMm) {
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
  const pts = raw.map(([x, y]) => [Math.round(x * k), Math.round((y - cy) * k)])
  let area = 0
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length]
    area += p[0] * q[1] - q[0] * p[1]
  })
  return area < 0 ? pts.reverse() : pts
}

function inPolygon(polygons, x, y) {
  let inside = false
  for (const poly of polygons) {
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i]
      const [xj, yj] = poly[j]
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
    }
  }
  return inside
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

/** Coarse grid search for the NFC pocket centre: inside the heart with the wall all round, nearest the widest region. */
function findPocketCentre(heartSection, heartPolygons, stickerMm) {
  const radiusUm = ((stickerMm + NFC_CLEARANCE_MM) / 2 + NFC_WALL_MM) * MANIFOLD_SCALE
  const safeZone = heartSection.offset(-radiusUm, 'Round', 2, 96)
  const polys = safeZone.toPolygons()
  safeZone.delete()
  if (!polys.length) return undefined
  // widest row of the heart
  let widest = { w: 0, y: 0 }
  const b = heartSection.bounds()
  for (let y = b.min[1]; y <= b.max[1]; y += MANIFOLD_SCALE * 0.25) {
    const w = widthAt(heartPolygons, y)
    if (w && w[1] - w[0] > widest.w) widest = { w: w[1] - w[0], y }
  }
  let best
  const step = MANIFOLD_SCALE * 0.5
  for (let x = b.min[0]; x <= b.max[0]; x += step) {
    for (let y = b.min[1]; y <= b.max[1]; y += step) {
      if (!inPolygon(polys, x, y)) continue
      const d = Math.hypot(x, y - widest.y)
      if (!best || d < best.d) best = { x, y, d }
    }
  }
  return best ? [best.x, best.y] : undefined
}

/**
 * @param {import('manifold-3d').ManifoldToplevel} wasm
 * @param {object} input  engine params; `discDiameterMm` is the overall heart width; `heartRim` (default true)
 * @param {boolean} includeExport
 * @param {object} [fontOverride] name font definition (with data) instead of loading by id
 */
export async function buildHeartName(wasm, input, includeExport = false, fontOverride) {
  const started = performance.now()
  const issues = []
  const name = String(input.text ?? '').normalize('NFC').trim().replace(/\s+/g, ' ')
  if (!name) return fail(issues, 'empty-text', 'Enter a name to write across the heart.')
  if ([...name].length > MAX_NAME_LENGTH) return fail(issues, 'text-too-long', `Shorten the name to ${MAX_NAME_LENGTH} characters or fewer.`)

  const widthRaw = Number.isFinite(input.discDiameterMm) ? input.discDiameterMm : DEFAULTS.discDiameterMm
  const widthMm = Math.min(MAX_WIDTH_MM, Math.max(MIN_WIDTH_MM, widthRaw))
  const baseThicknessMm = Number.isFinite(input.baseThicknessMm) ? input.baseThicknessMm : DEFAULTS.baseThicknessMm
  const reliefDepthMm = Number.isFinite(input.reliefDepthMm) ? input.reliefDepthMm : DEFAULTS.reliefDepthMm
  const holeDiameterMm = Number.isFinite(input.holeDiameterMm) ? input.holeDiameterMm : DEFAULTS.holeDiameterMm
  const rim = input.heartRim !== false

  const nameDefinition = fontOverride ?? fontDefinition(input.fontId)
  let nameFont
  try {
    nameFont = await loadFont(nameDefinition)
  } catch {
    return fail(issues, 'font-load', 'Could not load the selected font.')
  }
  const missing = hasRequiredGlyphs(nameFont, name)
  if (missing) return fail(issues, 'missing-glyph', `The ${nameDefinition.name} font does not contain "${missing}".`)

  const nameOutline = flattenText(nameFont, name, widthMm * 0.16, 0.4)
  if (!nameOutline.polygons.length) return fail(issues, 'empty-outline', 'This name does not produce a usable outline.')

  const owned = []
  const keep = (item) => {
    owned.push(item)
    return item
  }
  try {
    // --- heart, with the pointed tip and the notch slightly softened ---
    const sharp = keep(wasm.CrossSection.ofPolygons([heartPolygon(widthMm)], 'EvenOdd'))
    const r = 0.9 * MANIFOLD_SCALE
    const eroded = keep(sharp.offset(-r, 'Round', 2, 48))
    const opened = keep(eroded.offset(r, 'Round', 2, 48))
    const grown = keep(opened.offset(r, 'Round', 2, 48))
    const heart = keep(grown.offset(-r, 'Round', 2, 48))
    const heartPolys = heart.toPolygons()
    const hb = heart.bounds()
    const heightUm = hb.max[1] - hb.min[1]

    // --- name: biggest size that fits fully inside the inset heart ---
    const insetMm = (rim ? RIM_OUTER_MM + RIM_WIDTH_MM + NAME_GAP_MM : 2.2)
    const room = keep(heart.offset(-insetMm * MANIFOLD_SCALE, 'Round', 2, 96))
    const rawName = keep(toSection(wasm, nameOutline))
    const nb = rawName.bounds()
    const nameW = nb.max[0] - nb.min[0]
    const nameH = nb.max[1] - nb.min[1]
    const centred = keep(rawName.translate([-(nb.min[0] + nb.max[0]) / 2, -(nb.min[1] + nb.max[1]) / 2]))
    const nameArea = centred.area()

    // preferred centre: slightly above the geometric centre, where the heart is widest
    const preferredY = heightUm * 0.05
    const offsets = []
    for (let dy = -0.14; dy <= 0.14001; dy += 0.02) offsets.push(preferredY + dy * heightUm)
    offsets.sort((a, b) => Math.abs(a - preferredY) - Math.abs(b - preferredY))
    const maxScale = Math.min((widthMm * 0.15 * MANIFOLD_SCALE) / nameH, (widthMm * 0.9 * MANIFOLD_SCALE) / nameW)
    let nameSection
    let letterMm = 0
    for (let scale = maxScale; scale * nameH >= MIN_LETTER_MM * MANIFOLD_SCALE && !nameSection; scale *= 0.96) {
      const scaled = centred.scale([scale, scale])
      const halfW = (nameW * scale) / 2
      for (const y of offsets) {
        const span = widthAt(room.toPolygons(), y)
        if (!span || span[1] - span[0] < halfW * 2) continue
        const placed = scaled.translate([0, y])
        const outside = placed.subtract(room)
        const clipped = outside.area()
        outside.delete()
        if (clipped < nameArea * scale * scale * 0.002) {
          nameSection = placed
          letterMm = (nameH * scale) / MANIFOLD_SCALE
          break
        }
        placed.delete()
      }
      scaled.delete()
    }
    if (!nameSection) return fail(issues, 'text-too-long', 'The name is too long for this heart. Shorten it or choose a larger heart.')
    keep(nameSection)
    const nameInHeart = keep(nameSection.intersect(room))

    // --- relief = name (+ thin rim line) ---
    let lettering = nameInHeart
    if (rim) {
      const outer = keep(heart.offset(-RIM_OUTER_MM * MANIFOLD_SCALE, 'Round', 2, 96))
      const inner = keep(heart.offset(-(RIM_OUTER_MM + RIM_WIDTH_MM) * MANIFOLD_SCALE, 'Round', 2, 96))
      const ring = keep(outer.subtract(inner))
      lettering = keep(nameInHeart.add(ring))
    }

    // --- ring loop in the top notch ---
    const keyring = keyringMetrics(holeDiameterMm)
    const holeR = (holeDiameterMm * MANIFOLD_SCALE) / 2
    const outerR = holeR + keyring.wallMm * MANIFOLD_SCALE
    // lobe tops and notch bottom, measured from the outline
    const topY = hb.max[1]
    let notchY = topY
    const nw = widthAt(heartPolys, 0)
    // notch bottom: highest boundary point at x=0 (scan down from the top)
    for (let y = topY; y > hb.min[1]; y -= MANIFOLD_SCALE * 0.05) {
      if (inPolygon(heartPolys, 0, y)) {
        notchY = y
        break
      }
    }
    void nw
    const centreY = topY + holeR * 0.55
    const hole = keep(wasm.CrossSection.circle(holeR, 96).translate([0, centreY]))
    const outerCircle = keep(wasm.CrossSection.circle(outerR, 96).translate([0, centreY]))
    const rootW = Math.max(6 * MANIFOLD_SCALE, outerR * 1.2)
    const root = keep(wasm.CrossSection.ofPolygons([[[-rootW / 2, notchY - 2.5 * MANIFOLD_SCALE], [rootW / 2, notchY - 2.5 * MANIFOLD_SCALE], [rootW / 2, centreY], [-rootW / 2, centreY]]], 'EvenOdd'))
    const tabOuter = keep(wasm.CrossSection.hull([outerCircle, root]))
    const withTab = keep(heart.add(tabOuter))
    const outline = keep(withTab.subtract(hole))

    const thicknessUm = Math.round(baseThicknessMm * MANIFOLD_SCALE)
    let base = outline.extrude(thicknessUm)

    // --- NFC pocket ---
    const stickerMm = NFC_POCKET_SIZES_MM.includes(input.nfcPocketMm) ? input.nfcPocketMm : 0
    let nfcUnsafe
    if (stickerMm) {
      const centre = findPocketCentre(heart, heartPolys, stickerMm)
      const depthMm = Math.min(NFC_DEPTH_MM, baseThicknessMm - 0.6)
      if (!centre || depthMm <= 0) {
        nfcUnsafe = stickerMm
      } else {
        const circle = wasm.CrossSection.circle(((stickerMm + NFC_CLEARANCE_MM) / 2) * MANIFOLD_SCALE, 96).translate(centre)
        const cutter = circle.extrude(Math.round(depthMm * MANIFOLD_SCALE))
        circle.delete()
        const cut = base.subtract(cutter)
        cutter.delete()
        base.delete()
        base = cut
      }
    }

    const reliefSolid = lettering.extrude(Math.round((reliefDepthMm + 0.15) * MANIFOLD_SCALE)).translate([0, 0, thicknessUm - 150])
    const model = base.add(reliefSolid)
    const partition = partitionMaterialSolids(base, reliefSolid, model)
    const partitionedBase = partition.base
    owned.push(model, reliefSolid, partitionedBase)

    const bounds = model.boundingBox()
    const baseMesh = asMesh(partitionedBase)
    const reliefMesh = asMesh(reliefSolid)
    const exportMesh = includeExport ? asMesh(model) : undefined
    const components = model.decompose()
    const solidCount = components.filter((component) => component.volume() > 0).length
    components.forEach((component) => component.delete())

    const connected = solidCount === 1
    let printable = model.status() === 'NoError' && finiteBounds(bounds) && validateMesh(baseMesh) && validateMesh(reliefMesh)
    if (nfcUnsafe) {
      issues.push({ severity: 'error', code: 'nfc-pocket-unsafe', message: `The ${nfcUnsafe} mm NFC sticker pocket does not fit this heart. Use a smaller sticker or a larger heart.` })
      printable = false
    }
    if (!connected) {
      issues.push({ severity: 'error', code: 'disconnected', message: 'Part of the lettering is not attached to the heart. Try a shorter name or a larger heart.' })
      printable = false
    }
    if (lettering.isEmpty()) {
      issues.push({ severity: 'error', code: 'empty-outline', message: 'The lettering does not fit on the heart.' })
      printable = false
    }

    const result = {
      generationId: 0,
      baseMesh,
      reliefMesh,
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
      parts: [
        { id: 'base', name: APPEARANCE.base.name, role: 'base', mesh: baseMesh },
        { id: 'relief', name: APPEARANCE.relief.name, role: 'relief', mesh: reliefMesh },
      ],
      validation: { mesh: 'passed', connectivity: connected ? 'connected' : 'separate-parts', manufacturing: 'software-checked', physical: 'unverified' },
      timings: { generationMs: performance.now() - started },
    }
    return { result, exportMesh }
  } finally {
    owned.forEach(safeDelete)
  }
}
