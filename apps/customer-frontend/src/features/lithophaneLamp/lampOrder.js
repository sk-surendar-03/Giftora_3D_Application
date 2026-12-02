// What the Lithophane Lamp Creator sends to the existing cart and order system.
// Pure module: no DOM, no network, no React, so it can be unit-tested in node.
//
// Lamp creator designs reuse the existing LITHOPHANE_DESIGN item type and the /photo-lamp-designs
// endpoints. The photo is processed in the browser and never uploaded: the design is identified by
// `lamp.imageDigest` (see computeImageDigest) and the manufacturing files are the generated STLs.
import { computeUnitPriceCents } from '../photoLampStudio/photoLampOrder.js'
import { defaultParams } from './engine/params'

// Creator shape id -> backend template id (apps/backend .../lithophaneDesignOptions.js).
export const LAMP_TEMPLATE_ID_BY_SHAPE = Object.freeze({
  flat: 'lamp_flat',
  frame: 'lamp_frame',
  cylinder: 'lamp_cylinder',
  box: 'lamp_box',
  arc: 'lamp_arc',
  polygon: 'lamp_polygon',
  lampshade: 'lamp_lampshade',
  ball: 'lamp_ball',
  ornament: 'lamp_ornament',
  heart: 'lamp_heart',
})

export const LAMP_SHAPE_IDS = Object.freeze(Object.keys(LAMP_TEMPLATE_ID_BY_SHAPE))

// PLACEHOLDER PRICES FOR OWNER REVIEW. Mirror of DEFAULT_LITHOPHANE_TEMPLATE_BASE_PRICES in the
// backend (a test keeps the two equal). Used only until the live options load; the server
// recomputes the price from its own (admin-editable) configuration.
export const LAMP_DEFAULT_BASE_PRICES_CENTS = Object.freeze({
  lamp_flat: 69900,
  lamp_frame: 69900,
  lamp_cylinder: 79900,
  lamp_box: 99900,
  lamp_arc: 74900,
  lamp_polygon: 129900,
  lamp_lampshade: 79900,
  lamp_ball: 109900,
  lamp_ornament: 59900,
  lamp_heart: 84900,
})

// Limits of the existing endpoints (see photoLampRules.js and the backend routes).
export const LAMP_MIN_SOLID_VOLUME_CM3 = 1
export const LAMP_MAX_SOLID_VOLUME_CM3 = 5000

export function templateIdForLampShape(shapeId) {
  const id = LAMP_TEMPLATE_ID_BY_SHAPE[shapeId]
  if (!id) throw new Error(`Unknown lamp shape "${shapeId}".`)
  return id
}

export function isLampTemplateId(templateId) {
  return Object.values(LAMP_TEMPLATE_ID_BY_SHAPE).includes(templateId)
}

// --- Parts -------------------------------------------------------------------------------

/**
 * Splits generated parts into the three files the existing order flow stores:
 *   panel = the lithophane relief (a 'shade' part counts as the panel only when there is no 'lithophane' part),
 *   base  = 'base',
 *   cap   = everything else (lid, frame, loop, ...), merged into one file.
 * Parts within a group are merged into one mesh because each endpoint stores a single STL.
 */
export function partitionLampParts(parts) {
  const list = Array.isArray(parts) ? parts : []
  const hasLithophane = list.some((p) => p.name === 'lithophane')
  const panel = []
  const base = []
  const cap = []
  for (const part of list) {
    if (part.name === 'lithophane' || (!hasLithophane && part.name === 'shade')) panel.push(part)
    else if (part.name === 'base') base.push(part)
    else cap.push(part)
  }
  return { panel, base, cap }
}

/** Concatenates meshes into one (indices re-based). The pieces stay separate shells. */
export function mergeLampParts(parts, name = 'lithophane') {
  const list = Array.isArray(parts) ? parts : []
  if (list.length === 0) return null
  if (list.length === 1) return list[0]
  let vertexFloats = 0
  let indexCount = 0
  for (const p of list) {
    vertexFloats += p.positions.length
    indexCount += p.indices.length
  }
  const positions = new Float32Array(vertexFloats)
  const indices = new Uint32Array(indexCount)
  let vOffset = 0
  let iOffset = 0
  for (const p of list) {
    positions.set(p.positions, vOffset)
    const base = vOffset / 3
    for (let i = 0; i < p.indices.length; i++) indices[iOffset + i] = p.indices[i] + base
    vOffset += p.positions.length
    iOffset += p.indices.length
  }
  return { name, positions, indices, colorHint: list[0].colorHint }
}

/**
 * Solid volume in cm3, computed the way the backend measures an uploaded STL:
 * |sum of a.(b x c)| / 6 on float32 vertices.
 */
export function lampPartsVolumeCm3(parts) {
  let sixTimesVolume = 0
  for (const part of Array.isArray(parts) ? parts : []) {
    const pos = part.positions
    const idx = part.indices
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3
      const b = idx[t + 1] * 3
      const c = idx[t + 2] * 3
      const ax = Math.fround(pos[a]), ay = Math.fround(pos[a + 1]), az = Math.fround(pos[a + 2])
      const bx = Math.fround(pos[b]), by = Math.fround(pos[b + 1]), bz = Math.fround(pos[b + 2])
      const cx = Math.fround(pos[c]), cy = Math.fround(pos[c + 1]), cz = Math.fround(pos[c + 2])
      sixTimesVolume += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)
    }
  }
  return Math.abs(sixTimesVolume) / 6 / 1000
}

// --- Identity ----------------------------------------------------------------------------

/**
 * SHA-256 (hex) of the edited image exactly as the generator sees it (width, height and the
 * normalised thickness values). It replaces the uploaded photo as the design's identity, so two
 * different photos with identical settings are different designs, while nothing about the photo
 * itself leaves the browser.
 */
export async function computeImageDigest(thicknessGrid, subtle = globalThis.crypto?.subtle) {
  if (!subtle) throw new Error('This browser cannot compute the design fingerprint (Web Crypto is unavailable).')
  const { width, height, data } = thicknessGrid ?? {}
  if (!(width > 0 && height > 0) || !data || data.length !== width * height) {
    throw new Error('The edited photo is not ready yet.')
  }
  // A lamp with a picture of its own on other faces fingerprints those too (a lamp with one picture hashes as before).
  const grids = [{ width, height, data }]
  for (const g of thicknessGrid.more ?? []) grids.push(g ?? { width: 0, height: 0, data: new Float32Array(0) })
  const parts = grids.map((g) => {
    const dataBytes = new Uint8Array(g.data.buffer, g.data.byteOffset, g.data.byteLength)
    const part = new Uint8Array(8 + dataBytes.length)
    const header = new DataView(part.buffer)
    header.setUint32(0, g.width, true)
    header.setUint32(4, g.height, true)
    part.set(dataBytes, 8)
    return part
  })
  const bytes = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    bytes.set(p, at)
    at += p.length
  }
  const digest = await subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

// --- Design config -----------------------------------------------------------------------

const TONE_KEYS = ['brightness', 'contrast', 'exposureStops', 'gamma', 'invert']
const TRANSFORM_KEYS = ['rotationDeg', 'flipH', 'flipV', 'zoom', 'panX', 'panY', 'cropAspect']

/** The image settings sent with the design (tone + transform), restricted to the keys the server knows. */
export function pickLampImageSettings({ tone, transform } = {}) {
  const out = {}
  for (const key of TONE_KEYS) if (tone && tone[key] !== undefined) out[key] = tone[key]
  for (const key of TRANSFORM_KEYS) if (transform && transform[key] !== undefined) out[key] = transform[key]
  return out
}

/** designConfig for the create-design request (also what the price is computed from). */
// The server keeps at most this many settings per lamp design (lithophaneDesignValidator MAX_LAMP_PARAMS).
export const LAMP_MAX_STORED_PARAMS = 40
// Settings the server reads itself; always stored.
const ALWAYS_STORED = ['baseEnabled', 'minThicknessMm', 'maxThicknessMm', 'quality']

/**
 * The settings stored with a design. A shape with more settings than the server keeps (the flat picture and the
 * polygon lamp have 50 to 60) stores those that differ from the shape's defaults; the rest are the defaults of
 * generatorVersion. Shapes within the limit store every setting, as before.
 */
export function storedLampParams(shapeId, params) {
  const p = params && typeof params === 'object' ? params : {}
  if (Object.keys(p).length <= LAMP_MAX_STORED_PARAMS) return { ...p }
  let defaults = {}
  try {
    defaults = defaultParams(shapeId)
  } catch {
    /* unknown shape: the caller's own check reports it */
  }
  const out = {}
  for (const [k, v] of Object.entries(p)) if (ALWAYS_STORED.includes(k) || defaults[k] !== v) out[k] = v
  return Object.fromEntries(Object.entries(out).slice(0, LAMP_MAX_STORED_PARAMS))
}

export function buildLampDesignConfig({ shapeId, params, tone, transform, imageDigest, lighting, generatorVersion = 'lamp-1' } = {}) {
  templateIdForLampShape(shapeId)
  const p = params && typeof params === 'object' ? params : {}
  return {
    base: { type: p.baseEnabled === false ? 'none' : 'printed', profile: 'default' },
    lighting: { puckType: lighting?.puckType ?? 'warm_white' },
    lamp: {
      shapeId,
      params: storedLampParams(shapeId, p),
      image: pickLampImageSettings({ tone, transform }),
      imageDigest,
      generatorVersion,
    },
  }
}

/** The create-design request body. No photo is referenced: photoKeys stays empty. */
export function buildLampCreateInput({ title, shapeId, designConfig, meshValidation } = {}) {
  return {
    title: String(title || 'Custom Lithophane Lamp').slice(0, 100),
    templateId: templateIdForLampShape(shapeId),
    photoKeys: [],
    designConfig,
    ...(meshValidation ? { meshValidation, requiresManualReview: Boolean(meshValidation.requiresManualReview) } : {}),
  }
}

// --- Price -------------------------------------------------------------------------------

/**
 * Unit price in cents, the same formula the backend uses (priceForLithophane). `options` is the result
 * of fetchPhotoLampOptions(); lamp templates missing from it fall back to the placeholder prices.
 * A lamp is always one modelled photo, so there is never an extra-photo fee.
 */
export function estimateLampUnitPriceCents({ shapeId, solidVolumeCm3, designConfig, options } = {}) {
  const templateId = templateIdForLampShape(shapeId)
  const templates = Array.isArray(options?.templates) ? options.templates : []
  const live = templates.find((t) => t.id === templateId)
  const withLamp = Number.isInteger(live?.basePriceCents)
    ? options
    : {
        ...(options ?? {}),
        templates: [...templates, { id: templateId, basePriceCents: LAMP_DEFAULT_BASE_PRICES_CENTS[templateId] }],
      }
  return computeUnitPriceCents({ templateId, solidVolumeCm3, designConfig, options: withLamp, photoCount: 1 })
}
