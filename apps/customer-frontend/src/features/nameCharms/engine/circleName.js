// "Circle name" charm: a round disc with the name written around the rim, one
// letter at a time along the circle, and a big initial in the middle. Three
// separately coloured parts: the disc, the name, and the initial.
// Written for this project; it reuses the engine's font, outline and ring
// helpers and returns the buildKeychain result shape plus an `accentMesh`.

import { MANIFOLD_SCALE, asMesh, finiteBounds, partitionMaterialSolids, validateMesh } from '../../customiser/geometry/build/manifoldUtils.js'
import { fontDefinition } from '../../customiser/geometry/fonts/catalog.js'
import { loadFont } from '../../customiser/geometry/fonts/fontLoader.js'
import { DEFAULT_GEOMETRY_CONSTRAINTS, DEFAULT_PRINT_PROFILE, keyringMetrics } from '../../customiser/geometry/model/types.js'
import { ringAssembly } from '../../customiser/geometry/styles/styleBuilder.js'
import { cutDiscNfcPocket, nfcUnsafeIssue } from './discNfc.js'
import { flattenText, flattenTextGlyphs, hasRequiredGlyphs } from '../../customiser/geometry/textOutline.js'
import { fitAndCentre, toSection } from './initialDisc.js'

export const CIRCLE_NAME_TEMPLATE_ID = 'circle-name'

const DEFAULTS = { discDiameterMm: 55, baseThicknessMm: 2.4, reliefDepthMm: 1, holeDiameterMm: 5 }
const MAX_NAME_LENGTH = 20
const EDGE_MARGIN_MM = 2.5 // rim kept clear around the name
const GAP_MM = 2.5 // clear ring between the name and the initial
const MIN_LETTER_MM = 3.4 // smaller than this will not print cleanly
const MAX_SPAN = 0.9 // the name may cover at most 90% of the circle

const APPEARANCE = {
  base: { name: 'Disc', color: '#111111' },
  relief: { name: 'Name', color: '#F5F3EE' },
  accent: { name: 'Initial', color: '#1E88E5' },
}

function fail(issues, code, message) {
  issues.push({ severity: 'error', code, message })
  const empty = { positions: new Float32Array(), indices: new Uint32Array() }
  return {
    result: {
      generationId: 0,
      baseMesh: empty,
      reliefMesh: { positions: new Float32Array(), indices: new Uint32Array() },
      accentMesh: { positions: new Float32Array(), indices: new Uint32Array() },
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

/**
 * Lays the name's letters along a circle of radius `radiusMm`, centred on the top, each letter
 * turned so its top points away from the centre. Returns the combined section (µm) and the
 * letter height used, or null when the letters would be too small.
 */
function nameOnCircle(wasm, glyphs, radiusMm, targetLetterMm) {
  const totalAdvance = glyphs.reduce((sum, glyph) => sum + glyph.advance, 0)
  const maxSpanMm = MAX_SPAN * 2 * Math.PI * radiusMm
  const shrink = Math.min(1, maxSpanMm / totalAdvance)
  if (targetLetterMm * shrink < MIN_LETTER_MM) return null
  const total = totalAdvance * shrink
  let cursor = -total / 2
  let section = null
  for (const glyph of glyphs) {
    const centreOffset = cursor + (glyph.advance * shrink) / 2
    cursor += glyph.advance * shrink
    const angle = Math.PI / 2 - centreOffset / radiusMm // radians; the top of the circle is π/2
    const polygons = glyph.polygons.map((polygon) =>
      polygon.map(([x, y]) => [Math.round(x * shrink * MANIFOLD_SCALE), Math.round(y * shrink * MANIFOLD_SCALE)]),
    )
    if (!polygons.length) continue
    const flat = wasm.CrossSection.ofPolygons(polygons, 'EvenOdd')
    const turned = flat.rotate((angle - Math.PI / 2) * (180 / Math.PI))
    flat.delete()
    const placed = turned.translate([Math.cos(angle) * radiusMm * MANIFOLD_SCALE, Math.sin(angle) * radiusMm * MANIFOLD_SCALE])
    turned.delete()
    if (section) {
      const merged = section.add(placed)
      section.delete()
      placed.delete()
      section = merged
    } else {
      section = placed
    }
  }
  return { section, letterMm: targetLetterMm * shrink }
}

export async function buildCircleName(wasm, input, includeExport = false, fontOverride, initialFontOverride) {
  const started = performance.now()
  const issues = []
  const name = String(input.text ?? '').normalize('NFC').trim().replace(/\s+/g, ' ')
  const initial = [...String(input.initialText ?? '').normalize('NFC').trim()][0]
  if (!initial) return fail(issues, 'empty-initial', 'Enter an initial letter for the centre.')
  if (!name) return fail(issues, 'empty-text', 'Enter a name to write around the circle.')
  if ([...name].length > MAX_NAME_LENGTH) return fail(issues, 'text-too-long', `Shorten the name to ${MAX_NAME_LENGTH} characters or fewer.`)

  const diameterMm = Number.isFinite(input.discDiameterMm) ? input.discDiameterMm : DEFAULTS.discDiameterMm
  const baseThicknessMm = Number.isFinite(input.baseThicknessMm) ? input.baseThicknessMm : DEFAULTS.baseThicknessMm
  const reliefDepthMm = Number.isFinite(input.reliefDepthMm) ? input.reliefDepthMm : DEFAULTS.reliefDepthMm
  const holeDiameterMm = Number.isFinite(input.holeDiameterMm) ? input.holeDiameterMm : DEFAULTS.holeDiameterMm

  const nameDefinition = fontOverride ?? fontDefinition(input.fontId)
  const initialDefinition = initialFontOverride ?? fontDefinition(input.initialFontId ?? input.fontId)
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

  const radiusMm = diameterMm / 2
  // Letter height: about a fifth of the disc, kept to a printable range.
  const targetLetterMm = Math.min(9, Math.max(4.5, diameterMm * 0.16))
  const glyphs = flattenTextGlyphs(nameFont, name, targetLetterMm)
  if (!glyphs.length) return fail(issues, 'empty-outline', 'This name does not produce a usable outline.')
  // Letter-spacing so the name reads evenly on the curve.
  const nameRadiusMm = radiusMm - EDGE_MARGIN_MM - targetLetterMm / 2
  // Short names are spread along the rim (up to ~55% of the circle, never more than about a
  // letter-height of extra gap) so the charm looks balanced instead of bunched at the top.
  const naturalSpan = glyphs.reduce((sum, glyph) => sum + glyph.advance + 0.5, 0)
  const wantedSpan = Math.min(0.55 * 2 * Math.PI * nameRadiusMm, naturalSpan + glyphs.length * targetLetterMm * 0.4)
  const extraGap = Math.max(0, (wantedSpan - naturalSpan) / glyphs.length)
  const spaced = glyphs.map((glyph) => ({ ...glyph, advance: glyph.advance + 0.5 + extraGap }))
  const laid = nameOnCircle(wasm, spaced, nameRadiusMm, targetLetterMm)
  if (!laid) return fail(issues, 'text-too-long', 'The name is too long for this disc. Shorten it or choose a larger size.')
  const letterMm = laid.letterMm

  const initialRadiusMm = nameRadiusMm - letterMm / 2 - GAP_MM
  if (initialRadiusMm < 6) return fail(issues, 'text-too-long', 'The name leaves no room for the initial. Choose a larger size.')
  const initialOutline = flattenText(initialFont, initial, initialRadiusMm * 1.6, 0)
  if (!initialOutline.polygons.length) {
    laid.section.delete()
    return fail(issues, 'empty-outline', 'This initial does not produce a usable shape.')
  }
  const rawInitial = toSection(wasm, initialOutline)
  const side = initialRadiusMm * Math.SQRT2 * MANIFOLD_SCALE * 0.98
  const fitted = fitAndCentre(rawInitial, side, side)
  rawInitial.delete()
  const innerCircle = wasm.CrossSection.circle(initialRadiusMm * MANIFOLD_SCALE, 96)
  const initialSection = fitted.intersect(innerCircle)
  fitted.delete()
  innerCircle.delete()

  const disc = wasm.CrossSection.circle(radiusMm * MANIFOLD_SCALE, 128)
  const keyring = keyringMetrics(holeDiameterMm)
  const withRing = ringAssembly(wasm, disc, holeDiameterMm * MANIFOLD_SCALE, keyring.wallMm * MANIFOLD_SCALE, 'top', 0, 'round', holeDiameterMm * MANIFOLD_SCALE)
  disc.delete()

  const thicknessUm = Math.round(baseThicknessMm * MANIFOLD_SCALE)
  const heightUm = Math.round((reliefDepthMm + 0.15) * MANIFOLD_SCALE)
  let base = withRing.extrude(thicknessUm)
  const nfc = cutDiscNfcPocket(wasm, base, input, diameterMm / 2, baseThicknessMm)
  if (nfc) base = nfc.base
  const nameSolid = laid.section.extrude(heightUm).translate([0, 0, thicknessUm - 150])
  const initialSolid = initialSection.extrude(heightUm).translate([0, 0, thicknessUm - 150])
  const letters = nameSolid.add(initialSolid)
  const model = base.add(letters)
  const partition = partitionMaterialSolids(base, letters, model)
  const partitionedBase = partition.base

  const bounds = model.boundingBox()
  const baseMesh = asMesh(partitionedBase)
  const reliefMesh = asMesh(nameSolid)
  const accentMesh = asMesh(initialSolid)
  const exportMesh = includeExport ? asMesh(model) : undefined
  const components = model.decompose()
  const solidCount = components.filter((component) => component.volume() > 0).length
  components.forEach((component) => component.delete())

  const connected = solidCount === 1
  let printable = model.status() === 'NoError' && finiteBounds(bounds) && validateMesh(baseMesh) && validateMesh(reliefMesh) && validateMesh(accentMesh)
  if (nfc && !nfc.pocket.safe) {
    issues.push(nfcUnsafeIssue(nfc.pocket))
    printable = false
  }
  if (!connected) {
    issues.push({ severity: 'error', code: 'disconnected', message: 'Part of the lettering is not attached to the disc. Try a shorter name or a larger disc.' })
    printable = false
  }
  if (laid.section.isEmpty() || initialSection.isEmpty()) {
    issues.push({ severity: 'error', code: 'empty-outline', message: 'The lettering does not fit on the disc.' })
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
    parts: [
      { id: 'base', name: APPEARANCE.base.name, role: 'base', mesh: baseMesh },
      { id: 'relief', name: APPEARANCE.relief.name, role: 'relief', mesh: reliefMesh },
      { id: 'accent', name: APPEARANCE.accent.name, role: 'relief', mesh: accentMesh },
    ],
    validation: { mesh: 'passed', connectivity: connected ? 'connected' : 'separate-parts', manufacturing: 'software-checked', physical: 'unverified' },
    timings: { generationMs: performance.now() - started },
  }
  ;[model, nameSolid, initialSolid, letters, partitionedBase, withRing, laid.section, initialSection].forEach((item) => {
    try {
      item.delete()
    } catch {
      // already freed
    }
  })
  return { result, exportMesh }
}
