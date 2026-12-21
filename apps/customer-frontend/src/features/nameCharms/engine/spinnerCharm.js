// "Spinner" charm: a ring with a disc that spins freely inside it. It prints in one go with no
// supports: the disc has a core and a wider flange, the ring has a groove that holds the flange
// between two lips, and small gaps all round keep the two parts from fusing. The disc carries a
// big initial with the name under it.
// Own geometry written for this project; same helpers and result shape as circleName.js.
//
// Three colours: base = ring, accent = disc, relief = the initial and the name.

import { MANIFOLD_SCALE, asMesh, finiteBounds, validateMesh } from '../../customiser/geometry/build/manifoldUtils.js'
import { fontDefinition } from '../../customiser/geometry/fonts/catalog.js'
import { loadFont } from '../../customiser/geometry/fonts/fontLoader.js'
import { DEFAULT_GEOMETRY_CONSTRAINTS, DEFAULT_PRINT_PROFILE, keyringMetrics } from '../../customiser/geometry/model/types.js'
import { ringAssembly } from '../../customiser/geometry/styles/styleBuilder.js'
import { flattenText, hasRequiredGlyphs } from '../../customiser/geometry/textOutline.js'
import { fitAndCentre, toSection } from './initialDisc.js'

export const SPINNER_TEMPLATE_ID = 'spinner'

const DEFAULTS = { discDiameterMm: 55, baseThicknessMm: 2.4, reliefDepthMm: 1, holeDiameterMm: 5 }
const MAX_NAME_LENGTH = 16
const MIN_LETTER_MM = 3.4
const LIP_OVERLAP_MM = 2 // how far each lip reaches in over the flange
const SIDE_GAP_MM = 0.4 // sideways clearance between disc and ring
const FACE_GAP_MM = 0.3 // up/down clearance between the flange and the lips
const LIP_THICK_MM = 0.8

const APPEARANCE = {
  base: { name: 'Ring', color: '#E86A8F' },
  relief: { name: 'Initial & name', color: '#FFFFFF' },
  accent: { name: 'Disc', color: '#E0E0E0' },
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

/**
 * @param {import('manifold-3d').ManifoldToplevel} wasm
 * @param {object} input  engine params plus `initialText`; `discDiameterMm` is the ring's outer diameter
 * @param {boolean} includeExport
 * @param {object} [fontOverride] name font definition (with data) instead of loading by id
 * @param {object} [initialFontOverride] initial letter font definition
 */
export async function buildSpinnerCharm(wasm, input, includeExport = false, fontOverride, initialFontOverride) {
  const started = performance.now()
  const issues = []
  const name = String(input.text ?? '').normalize('NFC').trim().replace(/\s+/g, ' ')
  const initial = [...String(input.initialText ?? '').normalize('NFC').trim()][0]
  if (!initial) return fail(issues, 'empty-initial', 'Enter an initial letter for the disc.')
  if (!name) return fail(issues, 'empty-text', 'Enter a name for the disc.')
  if ([...name].length > MAX_NAME_LENGTH) return fail(issues, 'text-too-long', `Shorten the name to ${MAX_NAME_LENGTH} characters or fewer.`)

  const diameterMm = Math.min(70, Math.max(40, Number.isFinite(input.discDiameterMm) ? input.discDiameterMm : DEFAULTS.discDiameterMm))
  const baseThicknessMm = Number.isFinite(input.baseThicknessMm) ? input.baseThicknessMm : DEFAULTS.baseThicknessMm
  const reliefDepthMm = Number.isFinite(input.reliefDepthMm) ? input.reliefDepthMm : DEFAULTS.reliefDepthMm
  const holeDiameterMm = Number.isFinite(input.holeDiameterMm) ? Math.min(input.holeDiameterMm, 5) : DEFAULTS.holeDiameterMm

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

  // --- layout (mm) ---
  const outerR = diameterMm / 2
  const wallMm = Math.max(3.2, diameterMm * 0.065)
  const grooveR = outerR - wallMm
  const lipR = grooveR - LIP_OVERLAP_MM
  const coreR = lipR - SIDE_GAP_MM
  const flangeR = grooveR - SIDE_GAP_MM
  const thicknessMm = Math.max(3, baseThicknessMm + 0.6)
  const flangeThickMm = thicknessMm - 2 * LIP_THICK_MM - 2 * FACE_GAP_MM
  if (flangeThickMm < 0.6) return fail(issues, 'too-thin', 'The disc is too thin to spin freely. Choose a thicker option.')

  const um = (mm) => Math.round(mm * MANIFOLD_SCALE)
  const owned = []
  const keep = (item) => {
    owned.push(item)
    return item
  }
  try {
    // --- lettering on the disc face: big initial above, name below ---
    const initialOutline = flattenText(initialFont, initial, coreR * 1.1, 0)
    const nameOutline = flattenText(nameFont, name, coreR * 0.34, 0.4)
    if (!initialOutline.polygons.length || !nameOutline.polygons.length) return fail(issues, 'empty-outline', 'This text does not produce a usable outline.')
    const initialRaw = keep(toSection(wasm, initialOutline))
    const initialFit = keep(fitAndCentre(initialRaw, um(coreR * 1.05), um(coreR * 0.92)))
    const initialPlaced = keep(initialFit.translate([0, um(coreR * 0.3)]))
    const nameRaw = keep(toSection(wasm, nameOutline))
    const nameFit = keep(fitAndCentre(nameRaw, um(coreR * 1.2), um(coreR * 0.34)))
    const nb = nameFit.bounds()
    const letterMm = (nb.max[1] - nb.min[1]) / MANIFOLD_SCALE
    if (letterMm < MIN_LETTER_MM) return fail(issues, 'text-too-long', 'The name is too long for this disc. Shorten it or choose a larger size.')
    const namePlaced = keep(nameFit.translate([0, um(-coreR * 0.58)]))
    const lettering = keep(initialPlaced.add(namePlaced))

    // --- ring: outer circle with the hanging loop, three slabs (lip, groove, lip) ---
    const outer = keep(wasm.CrossSection.circle(um(outerR), 128))
    const keyring = keyringMetrics(holeDiameterMm)
    const withLoop = keep(ringAssembly(wasm, outer, um(holeDiameterMm), um(keyring.wallMm), 'top', 0, 'round', um(holeDiameterMm)))
    const lipHole = keep(wasm.CrossSection.circle(um(lipR), 128))
    const grooveHole = keep(wasm.CrossSection.circle(um(grooveR), 128))
    const lipSection = keep(withLoop.subtract(lipHole))
    const midSection = keep(withLoop.subtract(grooveHole))
    const lipThickUm = um(LIP_THICK_MM)
    const thicknessUm = um(thicknessMm)
    const ringBottom = keep(lipSection.extrude(lipThickUm))
    const ringMid = keep(keep(midSection.extrude(thicknessUm - 2 * lipThickUm)).translate([0, 0, lipThickUm]))
    const ringTop = keep(keep(lipSection.extrude(lipThickUm)).translate([0, 0, thicknessUm - lipThickUm]))
    const ringSolid = keep(keep(ringBottom.add(ringMid)).add(ringTop))

    // --- disc: core through the lips, flange inside the groove ---
    const coreSolid = keep(keep(wasm.CrossSection.circle(um(coreR), 128)).extrude(thicknessUm))
    const flangeLiftUm = lipThickUm + um(FACE_GAP_MM)
    const flangeSolid = keep(keep(keep(wasm.CrossSection.circle(um(flangeR), 128)).extrude(um(flangeThickMm))).translate([0, 0, flangeLiftUm]))
    const discSolid = keep(coreSolid.add(flangeSolid))

    // --- relief on the disc face ---
    const reliefSolid = keep(keep(lettering.extrude(um(reliefDepthMm + 0.15))).translate([0, 0, thicknessUm - 150]))
    const discBody = keep(discSolid.subtract(reliefSolid))
    const model = keep(keep(ringSolid.add(discSolid)).add(reliefSolid))

    const bounds = model.boundingBox()
    const baseMesh = asMesh(ringSolid)
    const accentMesh = asMesh(discBody)
    const reliefMesh = asMesh(reliefSolid)
    const exportMesh = includeExport ? asMesh(model) : undefined
    const components = model.decompose()
    const solidCount = components.filter((component) => component.volume() > 0).length
    components.forEach((component) => component.delete())

    // the ring and the disc must stay two separate pieces, or the disc could not spin
    const connected = solidCount === 2
    let printable = model.status() === 'NoError' && finiteBounds(bounds) && validateMesh(baseMesh) && validateMesh(accentMesh) && validateMesh(reliefMesh)
    if (!connected) {
      issues.push({ severity: 'error', code: 'disconnected', message: 'The disc is not free to spin inside the ring. Try a different size.' })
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
