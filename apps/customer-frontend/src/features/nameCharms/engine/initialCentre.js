// "Initial letter at the centre" charm: the big initial letter IS the keychain
// body (thickened into a sturdy plate, ring loop on top) and the name is written
// across the middle of the letter, raised in a second colour. Own geometry,
// reusing the engine helpers and the same result shape as buildInitialDisc.
//
// Two colours: base = the letter body, relief = the name.

import { MANIFOLD_SCALE, asMesh, finiteBounds, partitionMaterialSolids, validateMesh } from '../../customiser/geometry/build/manifoldUtils.js'
import { fontDefinition } from '../../customiser/geometry/fonts/catalog.js'
import { loadFont } from '../../customiser/geometry/fonts/fontLoader.js'
import { DEFAULT_GEOMETRY_CONSTRAINTS, DEFAULT_PRINT_PROFILE, keyringMetrics } from '../../customiser/geometry/model/types.js'
import { NFC_POCKET_SIZES_MM, ringAssembly } from '../../customiser/geometry/styles/styleBuilder.js'
import { flattenText, hasRequiredGlyphs } from '../../customiser/geometry/textOutline.js'

export const INITIAL_CENTRE_TEMPLATE_ID = 'initial-centre'

const DEFAULTS = { discDiameterMm: 55, baseThicknessMm: 2.4, reliefDepthMm: 1, holeDiameterMm: 5 }
const MIN_HEIGHT_MM = 40
const MAX_HEIGHT_MM = 70
const MAX_NAME_LENGTH = 14
const THICKEN_MM = 2
const NAME_MARGIN_MM = 0.5
const MIN_COVERAGE = 0.995 // the name must lie fully on the letter
const MIN_NAME_HEIGHT_MM = 3.4
const NFC_CLEARANCE_MM = 0.4
const NFC_DEPTH_MM = 1
const NFC_WALL_MM = 1.2

const APPEARANCE = {
  base: { name: 'Initial letter', color: '#111111' },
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

function toSection(wasm, outline) {
  const polygons = outline.polygons.map((polygon) => polygon.map(([x, y]) => [Math.round(x * MANIFOLD_SCALE), Math.round(y * MANIFOLD_SCALE)]))
  return wasm.CrossSection.ofPolygons(polygons, 'EvenOdd')
}

function del(...items) {
  items.forEach((item) => {
    try {
      item?.delete()
    } catch {
      // already freed
    }
  })
}

function componentCount(section) {
  const parts = section.decompose()
  const count = parts.filter((p) => p.area() > 0).length
  parts.forEach((p) => p.delete())
  return count
}

/** Scales a section uniformly to a target height (mm) within a max width, then centres it on the origin. */
function scaleToHeight(section, heightUm, maxWidthUm) {
  const b = section.bounds()
  const scale = Math.min(heightUm / (b.max[1] - b.min[1]), maxWidthUm / (b.max[0] - b.min[0]))
  const scaled = section.scale([scale, scale])
  const sb = scaled.bounds()
  const centred = scaled.translate([-(sb.min[0] + sb.max[0]) / 2, -(sb.min[1] + sb.max[1]) / 2])
  scaled.delete()
  return centred
}

/**
 * Places the name across the letter: largest height (down to the legible minimum) at the position
 * nearest the centre where (almost) all of it lies on the letter body.
 * @returns {{ section: object, heightMm: number } | null}
 */
// Candidate name positions as fractions of the letter's size, nearest the centre first.
const SEARCH_OFFSETS = (() => {
  const list = []
  for (let iy = -7; iy <= 7; iy += 1) for (let ix = -6; ix <= 6; ix += 1) list.push([ix * 0.05, iy * 0.05])
  return list.sort((p, q) => p[0] ** 2 + p[1] ** 2 - (q[0] ** 2 + q[1] ** 2))
})()

function placeName(wasm, rawName, nameLetterHeightRef, safeBody, bodyBounds, minHeightMm = MIN_NAME_HEIGHT_MM) {
  const nb = rawName.bounds()
  const nameW = nb.max[0] - nb.min[0]
  const nameH = nb.max[1] - nb.min[1]
  const bodyH = bodyBounds.max[1] - bodyBounds.min[1]
  const bodyW = bodyBounds.max[0] - bodyBounds.min[0]
  const cx = (bodyBounds.min[0] + bodyBounds.max[0]) / 2
  const cy = (bodyBounds.min[1] + bodyBounds.max[1]) / 2
  const maxScale = Math.min((0.3 * bodyH) / nameH, (1.1 * bodyW) / nameW)
  const minScale = (minHeightMm * MANIFOLD_SCALE) / nameLetterHeightRef
  if (maxScale < minScale) return null
  const steps = 12
  // Keep the name near the middle of the letter first (even if that means a smaller name); only
  // when it cannot fit there at all do we let it sit anywhere inside the letter.
  const central = SEARCH_OFFSETS.filter(([dx, dy]) => Math.abs(dx) <= 0.1 && Math.abs(dy) <= 0.12)
  return searchPlacement(central) ?? searchPlacement(SEARCH_OFFSETS)

  function searchPlacement(offsets) {
  for (let i = 0; i <= steps; i += 1) {
    const scale = maxScale - ((maxScale - minScale) * i) / steps
    const scaled = rawName.scale([scale, scale])
    const sb = scaled.bounds()
    const base = scaled.translate([-(sb.min[0] + sb.max[0]) / 2, -(sb.min[1] + sb.max[1]) / 2])
    scaled.delete()
    const area = base.area()
    let best = null
    for (const [dx, dy] of offsets) {
      const placed = base.translate([cx + dx * bodyW, cy + dy * bodyH])
      const inside = placed.intersect(safeBody)
      const covered = inside.area() / area
      inside.delete()
      if (covered >= MIN_COVERAGE) {
        best = placed
        break
      }
      placed.delete()
    }
    base.delete()
    if (best) return { section: best, heightMm: (scale * nameLetterHeightRef) / MANIFOLD_SCALE }
  }
  return null
  }
}

function cutLetterNfcPocket(wasm, baseSolid, input, body, baseThicknessMm) {
  const stickerMm = NFC_POCKET_SIZES_MM.includes(input.nfcPocketMm) ? input.nfcPocketMm : 0
  if (!stickerMm) return null
  const diameterMm = stickerMm + NFC_CLEARANCE_MM
  const depthMm = Math.min(NFC_DEPTH_MM, baseThicknessMm - 0.6)
  const unsafe = { base: baseSolid, pocket: { stickerMm, diameterMm, depthMm: 0, safe: false } }
  if (depthMm <= 0) return unsafe
  const valid = body.offset(-(diameterMm / 2 + NFC_WALL_MM) * MANIFOLD_SCALE, 'Round', 2, 48)
  if (valid.isEmpty()) {
    valid.delete()
    return unsafe
  }
  const b = body.bounds()
  const cx = (b.min[0] + b.max[0]) / 2
  const cy = (b.min[1] + b.max[1]) / 2
  const step = 1000
  const probe = wasm.CrossSection.square([200, 200], true)
  let best
  let bestDist = Infinity
  for (let x = b.min[0]; x <= b.max[0]; x += step) {
    for (let y = b.min[1]; y <= b.max[1]; y += step) {
      const dist = Math.hypot(x - cx, y - cy)
      if (dist >= bestDist) continue
      const hit = probe.translate([x, y]).intersect(valid)
      const ok = !hit.isEmpty()
      hit.delete()
      if (ok) {
        best = [x, y]
        bestDist = dist
      }
    }
  }
  probe.delete()
  valid.delete()
  if (!best) return unsafe
  const circle = wasm.CrossSection.circle((diameterMm / 2) * MANIFOLD_SCALE, 96).translate(best)
  const cutter = circle.extrude(Math.round(depthMm * MANIFOLD_SCALE))
  circle.delete()
  const cut = baseSolid.subtract(cutter)
  cutter.delete()
  baseSolid.delete()
  return { base: cut, pocket: { stickerMm, diameterMm, depthMm, safe: true } }
}

/**
 * @param {import('manifold-3d').ManifoldToplevel} wasm
 * @param {object} input  engine params plus `initialText`; `discDiameterMm` is the overall letter height
 * @param {boolean} includeExport
 * @param {object} [fontOverride] name font definition (with data) instead of loading by id
 * @param {object} [initialFontOverride] initial font definition
 */
export async function buildInitialCentre(wasm, input, includeExport = false, fontOverride, initialFontOverride) {
  const started = performance.now()
  const issues = []
  const name = String(input.text ?? '').normalize('NFC').trim().replace(/\s+/g, ' ')
  const initial = [...String(input.initialText ?? '').normalize('NFC').trim()][0]
  if (!initial) return fail(issues, 'empty-initial', 'Enter an initial letter.')
  if (!name) return fail(issues, 'empty-text', 'Enter a name to write across the initial.')
  if ([...name].length > MAX_NAME_LENGTH) return fail(issues, 'text-too-long', `Shorten the name to ${MAX_NAME_LENGTH} characters or fewer.`)

  const num = (v, d) => (Number.isFinite(v) ? v : d)
  const heightMm = Math.min(MAX_HEIGHT_MM, Math.max(MIN_HEIGHT_MM, num(input.discDiameterMm, DEFAULTS.discDiameterMm)))
  const baseThicknessMm = num(input.baseThicknessMm, DEFAULTS.baseThicknessMm)
  const reliefDepthMm = num(input.reliefDepthMm, DEFAULTS.reliefDepthMm)
  const holeDiameterMm = num(input.holeDiameterMm, DEFAULTS.holeDiameterMm)

  const nameDefinition = fontOverride ?? fontDefinition(input.fontId)
  const initialDefinition = initialFontOverride ?? fontDefinition(input.initialFontId ?? input.fontId ?? 'rubik')
  let nameFont
  let initialFont
  try {
    nameFont = await loadFont(nameDefinition)
    initialFont = await loadFont(initialDefinition)
  } catch {
    return fail(issues, 'font-load', 'Could not load the selected font.')
  }
  const missingInName = hasRequiredGlyphs(nameFont, name)
  if (missingInName) return fail(issues, 'missing-glyph', `The ${nameDefinition.name} font does not contain "${missingInName}".`)
  const missingInInitial = hasRequiredGlyphs(initialFont, initial)
  if (missingInInitial) return fail(issues, 'missing-glyph', `The ${initialDefinition.name} font does not contain "${missingInInitial}".`)

  const nameRefHeightMm = 10
  const initialOutline = flattenText(initialFont, initial, heightMm, 0)
  const nameOutline = flattenText(nameFont, name, nameRefHeightMm, 0.3)
  if (!initialOutline.polygons.length) return fail(issues, 'empty-outline', 'This initial does not produce a usable shape.')
  if (!nameOutline.polygons.length) return fail(issues, 'empty-outline', 'This name does not produce a usable outline.')

  // Letter body: the glyph, scaled so the thickened plate is the requested height, then thickened.
  const rawInitial = toSection(wasm, initialOutline)
  const rawName = toSection(wasm, nameOutline)
  // Letter body: the real glyph shape, thickened just enough to be a sturdy charm. Only slivers and
  // hairline gaps are closed, so curves, openings (C, G, S, R legs) and counters stay true to the
  // letter. If the name does not fit on the true shape, the letter is thickened a little more, step
  // by step, until it does (never beyond what that name needs).
  // With an NFC sticker pocket the letter needs a wide, solid area behind the sticker, so it keeps the
  // chunkier plate body; without one the true letter shape is used.
  const chunky = Number(input.nfcPocketMm) > 0
  const closeUm = Math.round((chunky ? heightMm * 0.1 : Math.max(0.6, heightMm * 0.018)) * MANIFOLD_SCALE)
  const makeBody = (thickenMm) => {
    const glyph = scaleToHeight(rawInitial, (heightMm - 2 * thickenMm) * MANIFOLD_SCALE, heightMm * 1.1 * MANIFOLD_SCALE)
    const grown = glyph.offset(thickenMm * MANIFOLD_SCALE, 'Round', 2, 48)
    const wide = grown.offset(closeUm, 'Round', 2, 48)
    const closed = wide.offset(-closeUm, 'Round', 2, 48)
    del(glyph, grown, wide)
    return closed
  }
  const baseThicken = chunky ? Math.max(THICKEN_MM, heightMm * 0.07) : Math.max(THICKEN_MM * 0.75, heightMm * 0.03)
  let body = null
  let safeBody = null
  let placed = null
  let splitLetter = false
  // First look for a comfortably readable name; only then accept the smallest legible one.
  const preferredNameMm = Math.max(MIN_NAME_HEIGHT_MM, Math.min(4.8, heightMm * 0.09))
  const attempts = chunky
    ? [0, 1, 2.5].map((extra) => ({ extra, nameMm: MIN_NAME_HEIGHT_MM }))
    : [
        ...[0, 1, 2, 3].map((extra) => ({ extra, nameMm: preferredNameMm })),
        ...[0, 1, 2, 3.5, 5, 7].map((extra) => ({ extra, nameMm: MIN_NAME_HEIGHT_MM })),
      ]
  for (const { extra, nameMm } of attempts) {
    const candidate = makeBody(baseThicken + extra)
    if (candidate.isEmpty()) {
      candidate.delete()
      continue
    }
    // Thin or split letters (i, j, :, %) need more thickening to become one piece.
    if (componentCount(candidate) > 1) {
      splitLetter = true
      candidate.delete()
      continue
    }
    const candidateBounds = candidate.bounds()
    const candidateSafe = candidate.offset(-NAME_MARGIN_MM * MANIFOLD_SCALE, 'Round', 2, 48)
    const candidatePlaced = candidateSafe.isEmpty() ? null : placeName(wasm, rawName, nameRefHeightMm * MANIFOLD_SCALE, candidateSafe, candidateBounds, nameMm)
    if (candidatePlaced) {
      body = candidate
      safeBody = candidateSafe
      placed = candidatePlaced
      break
    }
    del(candidate, candidateSafe)
  }
  rawInitial.delete()
  rawName.delete()
  if (!placed) {
    return fail(
      issues,
      splitLetter ? 'empty-outline' : 'text-too-long',
      splitLetter ? 'This initial does not produce a usable shape.' : 'The name does not fit legibly across this letter. Shorten the name or make the letter larger.',
    )
  }
  // The name lies fully on the letter body (placement requires it), so nothing hangs over the edge.
  const lettering = placed.section.intersect(body)
  del(placed.section, safeBody)

  const keyring = keyringMetrics(holeDiameterMm)
  const withRing = ringAssembly(wasm, body, holeDiameterMm * MANIFOLD_SCALE, keyring.wallMm * MANIFOLD_SCALE, 'top', 0, 'round', holeDiameterMm * MANIFOLD_SCALE)

  const thicknessUm = Math.round(baseThicknessMm * MANIFOLD_SCALE)
  let base = withRing.extrude(thicknessUm)
  const nfc = cutLetterNfcPocket(wasm, base, input, body, baseThicknessMm)
  if (nfc) base = nfc.base
  const reliefSolid = lettering.extrude(Math.round((reliefDepthMm + 0.15) * MANIFOLD_SCALE)).translate([0, 0, thicknessUm - 150])
  const model = base.add(reliefSolid)
  const partition = partitionMaterialSolids(base, reliefSolid, model)
  const partitionedBase = partition.base

  const bounds = model.boundingBox()
  const baseMesh = asMesh(partitionedBase)
  const reliefMesh = asMesh(reliefSolid)
  const exportMesh = includeExport ? asMesh(model) : undefined
  const components = model.decompose()
  const solidCount = components.filter((component) => component.volume() > 0).length
  components.forEach((component) => component.delete())

  const connected = solidCount === 1
  let printable = model.status() === 'NoError' && finiteBounds(bounds) && validateMesh(baseMesh) && validateMesh(reliefMesh)
  if (nfc && !nfc.pocket.safe) {
    issues.push({ severity: 'error', code: 'nfc-pocket-unsafe', message: `The ${nfc.pocket.stickerMm} mm NFC sticker pocket does not fit inside this letter. Use a smaller sticker or a larger letter.` })
    printable = false
  }
  if (!connected) {
    issues.push({ severity: 'error', code: 'disconnected', message: 'Parts of this letter are not joined together. Try a bolder letter font or a different initial.' })
    printable = false
  }
  if (lettering.isEmpty()) {
    issues.push({ severity: 'error', code: 'empty-outline', message: 'The name does not fit on the letter.' })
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
    parts: [
      { id: 'base', name: APPEARANCE.base.name, role: 'base', mesh: baseMesh },
      { id: 'relief', name: APPEARANCE.relief.name, role: 'relief', mesh: reliefMesh },
    ],
    validation: { mesh: 'passed', connectivity: connected ? 'connected' : 'separate-parts', manufacturing: 'software-checked', physical: 'unverified' },
    timings: { generationMs: performance.now() - started },
  }
  del(model, reliefSolid, partitionedBase, withRing, lettering, body)
  return { result, exportMesh }
}

