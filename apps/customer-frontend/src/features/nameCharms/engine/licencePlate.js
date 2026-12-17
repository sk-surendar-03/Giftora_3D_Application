// "Licence plate" charm: a rounded-rectangle number-plate keychain with a raised border,
// a coloured strip down the left edge carrying a short region code, and the registration
// text large in the middle. Three parts: plate (base), registration text + border + region
// code (relief) and the strip (accent). Reuses the engine's font, outline and ring helpers
// and returns the buildKeychain result shape plus an `accentMesh`.

import { MANIFOLD_SCALE, asMesh, finiteBounds, partitionMaterialSolids, validateMesh } from '../../customiser/geometry/build/manifoldUtils.js'
import { fontDefinition } from '../../customiser/geometry/fonts/catalog.js'
import { loadFont } from '../../customiser/geometry/fonts/fontLoader.js'
import { DEFAULT_GEOMETRY_CONSTRAINTS, DEFAULT_PRINT_PROFILE, keyringMetrics } from '../../customiser/geometry/model/types.js'
import { NFC_POCKET_SIZES_MM, ringAssembly } from '../../customiser/geometry/styles/styleBuilder.js'
import { flattenText, hasRequiredGlyphs } from '../../customiser/geometry/textOutline.js'
import { fitAndCentre, toSection } from './initialDisc.js'

export const LICENCE_PLATE_TEMPLATE_ID = 'licence-plate'

const DEFAULTS = { discDiameterMm: 60, baseThicknessMm: 2.4, reliefDepthMm: 1, holeDiameterMm: 5 }
const MIN_WIDTH_MM = 40
const MAX_WIDTH_MM = 70
const MAX_TEXT_LENGTH = 10
const MAX_REGION_LENGTH = 3
const CORNER_MM = 3
const BORDER_INSET_MM = 1.2 // plate edge to the outside of the border
const BORDER_WIDTH_MM = 0.8
const STRIP_GAP_MM = 0.6 // between the border and the strip
const TEXT_MARGIN_MM = 1.6
const MIN_LETTER_MM = 3.2
const NFC_CLEARANCE_MM = 0.4
const NFC_DEPTH_MM = 1
const NFC_WALL_MM = 2.5 // pocket stays clear of the border (border inner edge is 2 mm from the plate edge)

const APPEARANCE = {
  base: { name: 'Plate', color: '#F5F3EE' },
  relief: { name: 'Text & border', color: '#111111' },
  accent: { name: 'Region strip', color: '#1E88E5' },
}

const emptyMesh = () => ({ positions: new Float32Array(), indices: new Uint32Array() })

function fail(issues, code, message) {
  issues.push({ severity: 'error', code, message })
  return {
    result: {
      generationId: 0,
      baseMesh: emptyMesh(),
      reliefMesh: emptyMesh(),
      accentMesh: emptyMesh(),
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

/** Rounded rectangle centred on the origin, sizes in mm, returned in micrometres. */
function roundedRect(wasm, widthMm, heightMm, radiusMm) {
  const r = Math.max(0.01, Math.min(radiusMm, widthMm / 2 - 0.01, heightMm / 2 - 0.01))
  const square = wasm.CrossSection.square([(widthMm - 2 * r) * MANIFOLD_SCALE, (heightMm - 2 * r) * MANIFOLD_SCALE], true)
  const rounded = square.offset(r * MANIFOLD_SCALE, 'Round', 2, 48)
  square.delete()
  return rounded
}

/** Text scaled to a uniform height (not stretched), shrunk uniformly only if too wide; centred on the origin. */
function fitText(wasm, font, text, wantedHeightMm, maxWidthMm, maxHeightMm) {
  const outline = flattenText(font, text, wantedHeightMm, 0)
  if (!outline.polygons.length) return null
  const raw = toSection(wasm, outline)
  const fitted = fitAndCentre(raw, maxWidthMm * MANIFOLD_SCALE, maxHeightMm * MANIFOLD_SCALE)
  raw.delete()
  const b = fitted.bounds()
  return { section: fitted, heightMm: (b.max[1] - b.min[1]) / MANIFOLD_SCALE, widthMm: (b.max[0] - b.min[0]) / MANIFOLD_SCALE }
}

/** Round back pocket for an NFC sticker, nearest the centre of the plate that keeps a wall all round. */
function cutPlateNfcPocket(wasm, baseSolid, input, widthMm, heightMm, cornerMm, baseThicknessMm) {
  const stickerMm = NFC_POCKET_SIZES_MM.includes(input.nfcPocketMm) ? input.nfcPocketMm : 0
  if (!stickerMm) return null
  const diameterMm = stickerMm + NFC_CLEARANCE_MM
  const depthMm = Math.min(NFC_DEPTH_MM, baseThicknessMm - 0.6)
  const unsafe = { base: baseSolid, pocket: { stickerMm, diameterMm, depthMm: 0, safe: false } }
  if (depthMm <= 0) return unsafe
  const reach = diameterMm / 2 + NFC_WALL_MM
  const plate = roundedRect(wasm, widthMm, heightMm, cornerMm)
  let best = null
  const step = 0.5
  for (let x = -widthMm / 2; x <= widthMm / 2; x += step) {
    for (let y = -heightMm / 2; y <= heightMm / 2; y += step) {
      const distance = Math.hypot(x, y)
      if (best && distance >= best.distance) continue
      // Quick reject on the straight edges, then exact check on the rounded corners.
      if (Math.abs(x) + reach > widthMm / 2 || Math.abs(y) + reach > heightMm / 2) continue
      const dx = Math.abs(x) - (widthMm / 2 - cornerMm)
      const dy = Math.abs(y) - (heightMm / 2 - cornerMm)
      if (dx > 0 && dy > 0 && Math.hypot(dx, dy) + reach > cornerMm) continue
      best = { x, y, distance }
    }
  }
  plate.delete()
  if (!best) return unsafe
  const section = wasm.CrossSection.circle((diameterMm / 2) * MANIFOLD_SCALE, 96)
  const cutter = section.extrude(Math.round(depthMm * MANIFOLD_SCALE)).translate([best.x * MANIFOLD_SCALE, best.y * MANIFOLD_SCALE, 0])
  section.delete()
  const cut = baseSolid.subtract(cutter)
  cutter.delete()
  baseSolid.delete()
  return { base: cut, pocket: { stickerMm, diameterMm, depthMm, safe: true, centreMm: [best.x, best.y] } }
}

export async function buildLicencePlate(wasm, input, includeExport = false, fontOverride) {
  const started = performance.now()
  const issues = []
  const text = String(input.text ?? '').normalize('NFC').toUpperCase().replace(/[^A-Z0-9 -]/g, '').trim().replace(/\s+/g, ' ')
  const regionRaw = input.regionText === undefined || input.regionText === null ? 'IND' : String(input.regionText)
  const region = regionRaw.normalize('NFC').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, MAX_REGION_LENGTH)
  if (!text) return fail(issues, 'empty-text', 'Enter the registration text for the plate.')
  if ([...text.replace(/ /g, '')].length > MAX_TEXT_LENGTH || text.length > MAX_TEXT_LENGTH + 4) return fail(issues, 'text-too-long', `Shorten the plate text to ${MAX_TEXT_LENGTH} characters or fewer.`)

  const requested = Number.isFinite(input.discDiameterMm) ? input.discDiameterMm : DEFAULTS.discDiameterMm
  const widthMm = Math.min(MAX_WIDTH_MM, Math.max(MIN_WIDTH_MM, requested))
  const heightMm = widthMm / 2
  const baseThicknessMm = Number.isFinite(input.baseThicknessMm) ? input.baseThicknessMm : DEFAULTS.baseThicknessMm
  const reliefDepthMm = Number.isFinite(input.reliefDepthMm) ? input.reliefDepthMm : DEFAULTS.reliefDepthMm
  const holeDiameterMm = Number.isFinite(input.holeDiameterMm) ? input.holeDiameterMm : DEFAULTS.holeDiameterMm

  const definition = fontOverride ?? fontDefinition(input.fontId)
  let font
  try {
    font = await loadFont(definition)
  } catch {
    return fail(issues, 'font-load', 'Could not load the selected font.')
  }
  const missing = hasRequiredGlyphs(font, text + region)
  if (missing) return fail(issues, 'missing-glyph', `The ${definition.name} font does not contain "${missing}".`)

  // Layout (mm, plate centred on the origin).
  const innerLeft = -widthMm / 2 + BORDER_INSET_MM + BORDER_WIDTH_MM
  const innerRight = widthMm / 2 - BORDER_INSET_MM - BORDER_WIDTH_MM
  const innerTop = heightMm / 2 - BORDER_INSET_MM - BORDER_WIDTH_MM
  const innerHeight = 2 * innerTop
  const stripWidthMm = region ? Math.max(5.5, widthMm * 0.13) : 0
  const stripLeft = innerLeft + STRIP_GAP_MM
  const stripRight = stripLeft + stripWidthMm
  const textLeft = (region ? stripRight : innerLeft) + TEXT_MARGIN_MM
  const textRight = innerRight - TEXT_MARGIN_MM
  const textCentreX = (textLeft + textRight) / 2
  const availableWidthMm = textRight - textLeft
  const targetLetterMm = Math.min(innerHeight * 0.62, 13)

  const main = fitText(wasm, font, text, targetLetterMm, availableWidthMm, innerHeight - 2 * TEXT_MARGIN_MM)
  if (!main) return fail(issues, 'empty-outline', 'This text does not produce a usable outline.')
  if (main.heightMm < MIN_LETTER_MM) {
    main.section.delete()
    return fail(issues, 'text-too-long', 'The plate text is too long for this size. Shorten it or choose a wider plate.')
  }
  const mainPlaced = main.section.translate([textCentreX * MANIFOLD_SCALE, 0])
  main.section.delete()

  let regionPlaced = null
  if (region) {
    // Region code reads bottom-to-top along the strip.
    const code = fitText(wasm, font, region, stripWidthMm * 0.5, innerHeight * 0.8, stripWidthMm * 0.62)
    if (!code) {
      mainPlaced.delete()
      return fail(issues, 'empty-outline', 'The region code does not produce a usable outline.')
    }
    const turned = code.section.rotate(90)
    code.section.delete()
    regionPlaced = turned.translate([((stripLeft + stripRight) / 2) * MANIFOLD_SCALE, 0])
    turned.delete()
  }

  // Plate with the key-ring loop on the left.
  const plate = roundedRect(wasm, widthMm, heightMm, CORNER_MM)
  const keyring = keyringMetrics(holeDiameterMm)
  const withRing = ringAssembly(wasm, plate, holeDiameterMm * MANIFOLD_SCALE, keyring.wallMm * MANIFOLD_SCALE, 'left', 0, 'round', holeDiameterMm * MANIFOLD_SCALE)
  plate.delete()

  // Border frame.
  const outerFrame = roundedRect(wasm, widthMm - 2 * BORDER_INSET_MM, heightMm - 2 * BORDER_INSET_MM, CORNER_MM - BORDER_INSET_MM + 0.4)
  const innerFrame = roundedRect(wasm, widthMm - 2 * (BORDER_INSET_MM + BORDER_WIDTH_MM), heightMm - 2 * (BORDER_INSET_MM + BORDER_WIDTH_MM), CORNER_MM - BORDER_INSET_MM - BORDER_WIDTH_MM + 0.4)
  const frame = outerFrame.subtract(innerFrame)
  outerFrame.delete()
  innerFrame.delete()

  // Strip.
  let stripSection = null
  if (region) {
    const stripBox = roundedRect(wasm, stripWidthMm, innerHeight - 2 * STRIP_GAP_MM, 1)
    stripSection = stripBox.translate([((stripLeft + stripRight) / 2) * MANIFOLD_SCALE, 0])
    stripBox.delete()
  }

  const thicknessUm = Math.round(baseThicknessMm * MANIFOLD_SCALE)
  const fullUm = Math.round((reliefDepthMm + 0.15) * MANIFOLD_SCALE)
  const stripUm = Math.round((reliefDepthMm * 0.5 + 0.15) * MANIFOLD_SCALE)
  const lift = thicknessUm - 150

  let base = withRing.extrude(thicknessUm)
  const nfc = cutPlateNfcPocket(wasm, base, input, widthMm, heightMm, CORNER_MM, baseThicknessMm)
  if (nfc) base = nfc.base

  const mainSolid = mainPlaced.extrude(fullUm).translate([0, 0, lift])
  const frameSolid = frame.extrude(fullUm).translate([0, 0, lift])
  let reliefSolid = mainSolid.add(frameSolid)
  let stripSolid = null
  if (stripSection) {
    stripSolid = stripSection.extrude(stripUm).translate([0, 0, lift])
    // Region code sits on top of the strip, in the relief colour.
    const codeSolid = regionPlaced.extrude(fullUm - stripUm + 150).translate([0, 0, lift + stripUm - 150])
    const merged = reliefSolid.add(codeSolid)
    reliefSolid.delete()
    codeSolid.delete()
    reliefSolid = merged
  }
  const raised = stripSolid ? reliefSolid.add(stripSolid) : reliefSolid.translate([0, 0, 0])
  const model = base.add(raised)
  const partition = partitionMaterialSolids(base, raised, model)
  const partitionedBase = partition.base

  const bounds = model.boundingBox()
  const baseMesh = asMesh(partitionedBase)
  const reliefMesh = asMesh(reliefSolid)
  const accentMesh = stripSolid ? asMesh(stripSolid) : emptyMesh()
  const exportMesh = includeExport ? asMesh(model) : undefined
  const components = model.decompose()
  const solidCount = components.filter((component) => component.volume() > 0).length
  components.forEach((component) => component.delete())

  const connected = solidCount === 1
  let printable =
    model.status() === 'NoError' && finiteBounds(bounds) && validateMesh(baseMesh) && validateMesh(reliefMesh) && (!stripSolid || validateMesh(accentMesh))
  if (nfc && !nfc.pocket.safe) {
    issues.push({
      severity: 'error',
      code: 'nfc-pocket-unsafe',
      message: `The ${nfc.pocket.stickerMm} mm NFC sticker pocket does not fit this plate. Use a smaller sticker or a wider plate.`,
    })
    printable = false
  }
  if (!connected) {
    issues.push({ severity: 'error', code: 'disconnected', message: 'Part of the lettering is not attached to the plate. Try shorter text or a wider plate.' })
    printable = false
  }
  if (mainPlaced.isEmpty()) {
    issues.push({ severity: 'error', code: 'empty-outline', message: 'The lettering does not fit on the plate.' })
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
  ;[model, raised, mainSolid, frameSolid, reliefSolid, stripSolid, partitionedBase, withRing, mainPlaced, regionPlaced, frame, stripSection].forEach((item) => {
    try {
      item?.delete()
    } catch {
      // already freed
    }
  })
  return { result, exportMesh }
}
