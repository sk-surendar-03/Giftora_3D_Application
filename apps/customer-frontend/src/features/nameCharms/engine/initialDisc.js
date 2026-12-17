// "Initial + name" charm: a round disc with a ring loop on top, a big raised
// initial in the middle, and the name written across it. Written for this
// project (own geometry, no third-party design). It reuses the engine's
// helpers (fonts, text outlines, ring loop, mesh conversion) and returns the
// same result shape as buildKeychain, so the preview, checks and STL export
// work unchanged.
//
// Two colours, both readable: the disc is the base colour; the lettering
// (initial and name) is the raised colour, and where the name crosses the
// initial the two overlap is cut away so the name shows in the disc colour.

import { MANIFOLD_SCALE, asMesh, finiteBounds, partitionMaterialSolids, validateMesh } from '../../customiser/geometry/build/manifoldUtils.js'
import { fontDefinition } from '../../customiser/geometry/fonts/catalog.js'
import { loadFont } from '../../customiser/geometry/fonts/fontLoader.js'
import { DEFAULT_GEOMETRY_CONSTRAINTS, DEFAULT_PRINT_PROFILE, keyringMetrics } from '../../customiser/geometry/model/types.js'
import { ringAssembly } from '../../customiser/geometry/styles/styleBuilder.js'
import { cutDiscNfcPocket, nfcUnsafeIssue } from './discNfc.js'
import { flattenText, hasRequiredGlyphs } from '../../customiser/geometry/textOutline.js'

export const INITIAL_DISC_TEMPLATE_ID = 'initial-disc'

const DEFAULTS = { discDiameterMm: 50, baseThicknessMm: 2.4, reliefDepthMm: 1, holeDiameterMm: 5 }
const MAX_NAME_LENGTH = 16
const EDGE_MARGIN_MM = 3

const APPEARANCE = {
  base: { name: 'Disc', color: '#111111' },
  relief: { name: 'Initial and name', color: '#1E88E5' },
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

export function toSection(wasm, outline) {
  const polygons = outline.polygons.map((polygon) => polygon.map(([x, y]) => [Math.round(x * MANIFOLD_SCALE), Math.round(y * MANIFOLD_SCALE)]))
  return wasm.CrossSection.ofPolygons(polygons, 'EvenOdd')
}

/** Scales a section to fit inside a box, then centres it on the origin. */
export function fitAndCentre(section, maxWidthUm, maxHeightUm) {
  const bounds = section.bounds()
  const width = bounds.max[0] - bounds.min[0]
  const height = bounds.max[1] - bounds.min[1]
  const scale = Math.min(1, maxWidthUm / width, maxHeightUm / height)
  const scaled = scale < 1 ? section.scale([scale, scale]) : section.translate([0, 0])
  const b = scaled.bounds()
  const centred = scaled.translate([-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2])
  scaled.delete()
  return centred
}

/**
 * @param {import('manifold-3d').ManifoldToplevel} wasm
 * @param {object} input  engine params plus `initialText`, optional `discDiameterMm`
 * @param {boolean} includeExport
 * @param {object} [fontOverride] name font definition (with data) instead of loading by id
 * @param {object} [initialFontOverride] initial font definition
 */
export async function buildInitialDisc(wasm, input, includeExport = false, fontOverride, initialFontOverride) {
  const started = performance.now()
  const issues = []
  const name = String(input.text ?? '').normalize('NFC').trim().replace(/\s+/g, ' ')
  const initial = [...String(input.initialText ?? '').normalize('NFC').trim()][0]
  if (!initial) return fail(issues, 'empty-initial', 'Enter an initial letter.')
  if (!name) return fail(issues, 'empty-text', 'Enter a name to write across the initial.')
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

  const radiusUm = (diameterMm / 2) * MANIFOLD_SCALE
  const usableUm = radiusUm - EDGE_MARGIN_MM * MANIFOLD_SCALE

  const initialOutline = flattenText(initialFont, initial, diameterMm * 0.62, 0)
  const nameOutline = flattenText(nameFont, name, diameterMm * 0.16, 0.4)
  if (!initialOutline.polygons.length) return fail(issues, 'empty-outline', 'This initial does not produce a usable shape.')
  if (!nameOutline.polygons.length) return fail(issues, 'empty-outline', 'This name does not produce a usable outline.')

  const rawInitial = toSection(wasm, initialOutline)
  const rawName = toSection(wasm, nameOutline)
  // The initial stays inside the disc; the name must fit within the disc's chord at its height.
  const initialSection = fitAndCentre(rawInitial, usableUm * 1.7, usableUm * 1.7)
  const nameSection = fitAndCentre(rawName, usableUm * 1.75, usableUm * 0.5)
  rawInitial.delete()
  rawName.delete()

  const insideDisc = wasm.CrossSection.circle(usableUm, 128)
  const initialInDisc = initialSection.intersect(insideDisc)
  const nameInDisc = nameSection.intersect(insideDisc)
  insideDisc.delete()
  initialSection.delete()
  nameSection.delete()
  // XOR: lettering is raised everywhere except where the name overlaps the initial.
  const initialOnly = initialInDisc.subtract(nameInDisc)
  const nameOnly = nameInDisc.subtract(initialInDisc)
  const lettering = initialOnly.add(nameOnly)
  initialOnly.delete()
  nameOnly.delete()
  initialInDisc.delete()
  nameInDisc.delete()

  const disc = wasm.CrossSection.circle(radiusUm, 128)
  const keyring = keyringMetrics(holeDiameterMm)
  const withRing = ringAssembly(wasm, disc, holeDiameterMm * MANIFOLD_SCALE, keyring.wallMm * MANIFOLD_SCALE, 'top', 0, 'round', holeDiameterMm * MANIFOLD_SCALE)
  disc.delete()

  const thicknessUm = Math.round(baseThicknessMm * MANIFOLD_SCALE)
  let base = withRing.extrude(thicknessUm)
  const nfc = cutDiscNfcPocket(wasm, base, input, diameterMm / 2, baseThicknessMm)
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
    issues.push(nfcUnsafeIssue(nfc.pocket))
    printable = false
  }
  if (!connected) {
    issues.push({ severity: 'error', code: 'disconnected', message: 'Part of the lettering is not attached to the disc. Try a shorter name or a larger disc.' })
    printable = false
  }
  if (lettering.isEmpty()) {
    issues.push({ severity: 'error', code: 'empty-outline', message: 'The lettering does not fit on the disc.' })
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
  ;[model, reliefSolid, partitionedBase, withRing, lettering].forEach((item) => {
    try {
      item.delete()
    } catch {
      // already freed
    }
  })
  return { result, exportMesh }
}
