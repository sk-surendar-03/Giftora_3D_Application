// What the Photo Lamp page shows, charges and sends. Pure module: no DOM, no network.
// The price mirrors priceForLithophane() in
// apps/backend/src/modules/lithophaneDesigner/lithophaneDesignOptions.js so the estimate
// the customer sees matches what the server records after the STL upload.
import { getDefaultAdjustments } from './geometry/imageProcessor'

// Frontend studio shape id -> backend template id.
export const SHAPE_TO_TEMPLATE_ID = {
  cylinder: 'cylinder',
  rectangle: 'rectangle',
  four_sided: 'prism_4',
  prism_4: 'prism_4',
  heart: 'heart',
  curved: 'curved',
  moon: 'moon',
  hexagonal: 'lantern_6',
  lantern_6: 'lantern_6',
  circular: 'medallion',
  medallion: 'medallion',
  rotating: 'carousel_3',
  carousel_3: 'carousel_3',
}

export const MULTI_PHOTO_SHAPES = ['four_sided', 'prism_4', 'hexagonal', 'lantern_6', 'rotating', 'carousel_3']

// Default price of each photo beyond the first that is actually part of the 3D model (cents).
// The server reads the live value from options.pricing.addOns.extraPhotoCents and bills it from the
// modelled count it verifies (designConfig.modelledPhotoCount), so changing modelledPhotoCount()
// below is the only client change needed to charge for more photos later.
export const EXTRA_PHOTO_PRICE_CENTS = 2500
const SINGLE_PHOTO = 1

/**
 * How many photos are INCORPORATED into the generated design (not how many were uploaded).
 * Today every generator builds the model from ONE photo (the active one), so this is 1.
 * When multi-face mapping exists, return the number of photos the generators really use;
 * the price, summary card and cart payload all read this single helper.
 */
export function modelledPhotoCount(project) {
  return selectModelledPhoto(project?.photos, project?.activePhotoIndex) ? SINGLE_PHOTO : 0
}

export function templateIdForShape(shape) {
  return SHAPE_TO_TEMPLATE_ID[shape] || shape
}

/** The photo the geometry is built from. Same rule the page uses to generate the model. */
export function selectModelledPhoto(photos, activePhotoIndex) {
  const list = Array.isArray(photos) ? photos : []
  const index = Number.isInteger(activePhotoIndex) && list[activePhotoIndex] ? activePhotoIndex : 0
  return list[index] ? { photo: list[index], index } : null
}

export function isMultiPhotoShape(shape) {
  return MULTI_PHOTO_SHAPES.includes(shape)
}

export const ADJUSTMENT_KEYS = Object.keys(getDefaultAdjustments())
const CROP_ASPECTS = ['free', '1:1', '4:3', '16:9', '3:4', '9:16']
// Ranges the server validates (lithophaneDesignValidator.js NUMERIC_ADJUSTMENTS).
const ADJUSTMENT_RANGES = {
  brightness: [-100, 100],
  contrast: [-100, 100],
  gamma: [0.5, 2.5],
  sharpness: [0, 100],
  zoom: [1, 3],
  panX: [-100, 100],
  panY: [-100, 100],
}
const ROTATIONS = [0, 90, 180, 270]
const clamp = (v, [min, max]) => Math.min(max, Math.max(min, v))

/** The real client adjustment keys, with missing or invalid values replaced by the defaults. */
export function pickAdjustments(adjustments) {
  const defaults = getDefaultAdjustments()
  const src = adjustments && typeof adjustments === 'object' ? adjustments : {}
  const out = {}
  for (const key of ADJUSTMENT_KEYS) {
    const fallback = defaults[key]
    const value = src[key]
    if (typeof fallback === 'boolean') out[key] = typeof value === 'boolean' ? value : fallback
    else if (key === 'cropAspect') out[key] = CROP_ASPECTS.includes(value) ? value : fallback
    else if (key === 'rotation') out[key] = ROTATIONS.includes(value) ? value : fallback
    else out[key] = Number.isFinite(value) ? clamp(value, ADJUSTMENT_RANGES[key] || [-Infinity, Infinity]) : fallback
  }
  return out
}

// Server limits (lithophaneDesignValidator.js PRINT_ENUMS / PRINT_RANGES). Out-of-range values would
// be rejected with a 400, so send the closest valid value instead.
export function sanitizePrintSettingsForServer(printSettings) {
  const ps = printSettings && typeof printSettings === 'object' ? printSettings : {}
  const num = (v, range, fallback) => (Number.isFinite(v) ? clamp(v, range) : fallback)
  return {
    ...ps,
    samplingResolution: ['low', 'medium', 'high', 'ultra'].includes(ps.samplingResolution) ? ps.samplingResolution : 'medium',
    seamPosition: ['back', 'side', 'auto'].includes(ps.seamPosition) ? ps.seamPosition : 'auto',
    smoothingRadius: num(ps.smoothingRadius, [0, 3], 1),
    borderWidthMm: num(ps.borderWidthMm, [0, 20], 3),
    frameThicknessMm: num(ps.frameThicknessMm, [0, 20], 4),
    curveAngleDeg: num(ps.curveAngleDeg, [30, 360], 110),
  }
}

const toInt = (v) => (Number.isFinite(v) ? Math.round(v) : 0)

/** One photo entry of the create-design request. */
export function buildSanitizedPhoto(photo, slotIndex, { photoKey, sha256 } = {}) {
  return {
    slotIndex,
    photoKey: photoKey || undefined,
    sha256: sha256 || undefined,
    width: Number.isInteger(photo?.width) && photo.width > 0 ? photo.width : undefined,
    height: Number.isInteger(photo?.height) && photo.height > 0 ? photo.height : undefined,
    aspectRatio: photo?.aspectRatio,
    adjustments: pickAdjustments(photo?.adjustments),
    modelled: true,
  }
}

/** The designConfig that is both sent to the server and priced. */
export function buildDesignConfig({ printSettings, baseSettings, lightingSettings, personalization } = {}) {
  return {
    dimensions: {
      heightMm: printSettings?.modelHeightMm || 120,
      diameterMm: printSettings?.modelDiameterMm || 90,
      widthMm: printSettings?.modelWidthMm || 90,
      minThicknessMm: printSettings?.minThicknessMm || 0.8,
      maxThicknessMm: printSettings?.maxThicknessMm || 3.2,
    },
    base: {
      type: baseSettings?.enabled ? 'printed' : 'none',
      profile: baseSettings?.shape || 'circular',
    },
    lighting: {
      puckType: lightingSettings?.isOn ? (lightingSettings.colorPreset === 'cool' ? 'cool_white' : 'warm_white') : 'none',
    },
    personalization: {
      engravedText: personalization?.titleText || baseSettings?.engravedText || '',
      font: personalization?.fontFamily || 'Cinzel',
    },
  }
}

// --- Mesh validation ---------------------------------------------------------------------

// Policy switch. false (default, safest): a lamp whose mesh check is INVALID is blocked before
// anything is uploaded. true: the customer may order it after ticking an acknowledgement and it is
// sent flagged for manual engineering review. The backend has the matching switch
// (PHOTO_LAMP_ALLOW_INVALID_MESH in meshValidationPolicy.js) and refuses INVALID unless it is also
// enabled, so change both together.
export const ALLOW_INVALID_MESH_WITH_ACK = false

// Same wording as the backend's rejection so the customer sees one message either way.
export const INVALID_MESH_MESSAGE =
  'The 3D model failed the print-readiness check (it has open or broken surfaces), so this lamp cannot be ordered yet. Please adjust the design or contact support.'

/** Canonical status: VALID | WARNING | NEEDS_REVIEW | INVALID (null when no real check ran). */
export function normalizeMeshStatus(raw) {
  switch (String(raw ?? '').toUpperCase()) {
    case 'VALID':
      return 'VALID'
    case 'WARNING':
    case 'WARNINGS':
      return 'WARNING'
    case 'NEEDS_REVIEW':
      return 'NEEDS_REVIEW'
    case 'INVALID':
      return 'INVALID'
    default:
      return null
  }
}

/** What the customer may do with a lamp whose mesh check returned this report. */
export function meshOrderPolicy(report) {
  const status = normalizeMeshStatus(report?.status)
  if (status === 'NEEDS_REVIEW') {
    return {
      status,
      requiresManualReview: true,
      requiresAcknowledgement: false,
      blocked: false,
      notice:
        'The 3D file for this lamp has defects we may be able to repair. You can order it, but it will go to manual engineering review before production.',
    }
  }
  if (status === 'INVALID') {
    return {
      status,
      requiresManualReview: true,
      requiresAcknowledgement: ALLOW_INVALID_MESH_WITH_ACK,
      blocked: !ALLOW_INVALID_MESH_WITH_ACK,
      notice: ALLOW_INVALID_MESH_WITH_ACK
        ? 'The 3D file for this lamp is not print-ready. It will be held for manual engineering review and may change or be cancelled before production.'
        : INVALID_MESH_MESSAGE,
    }
  }
  return { status, requiresManualReview: false, requiresAcknowledgement: false, blocked: false, notice: null }
}

const MAX_REPORTED_ISSUES = 20

/** The whole mesh report as sent with the design. Omitted when no real validation ran. */
export function buildMeshValidationPayload(report) {
  const status = normalizeMeshStatus(report?.status)
  if (!status) return undefined
  const issues = Array.isArray(report.issues)
    ? report.issues.slice(0, MAX_REPORTED_ISSUES).map((i) => ({
        code: String(i?.code ?? ''),
        severity: String(i?.severity ?? ''),
        message: String(i?.message ?? '').slice(0, 300),
      }))
    : []
  return {
    status,
    requiresManualReview: meshOrderPolicy(report).requiresManualReview,
    openEdgeCount: toInt(report.openEdgeCount),
    nonManifoldEdgeCount: toInt(report.nonManifoldEdgeCount),
    degenerateTriangleCount: toInt(report.degenerateTriangleCount),
    triangleCount: toInt(report.triangleCount),
    issues,
  }
}

/** The create-design request body. */
export function buildCreateDesignInput({
  title,
  templateId,
  shape,
  photos,
  designConfig,
  printSettings,
  baseSettings,
  lightingSettings,
  personalization,
  meshValidation,
  photoCount,
  uploadedPhotoCount,
}) {
  return {
    title,
    templateId,
    shape,
    photoKeys: photos,
    photos,
    designConfig,
    printSettings,
    baseSettings,
    lightingSettings,
    personalization,
    ...(Number.isInteger(photoCount) ? { photoCount } : {}),
    ...(Number.isInteger(uploadedPhotoCount) ? { uploadedPhotoCount } : {}),
    ...(meshValidation ? { meshValidation, requiresManualReview: Boolean(meshValidation.requiresManualReview) } : {}),
  }
}

// --- Price (mirrors the backend) ---------------------------------------------------------

const DEFAULT_TEMPLATE_BASE_PRICES = {
  cylinder: 79900,
  rectangle: 69900,
  prism_4: 99900,
  heart: 84900,
  curved: 74900,
  moon: 109900,
  lantern_6: 129900,
  medallion: 59900,
  carousel_3: 139900,
  // Lithophane Lamp Creator templates. PLACEHOLDER PRICES FOR OWNER REVIEW: must equal the backend defaults
  // (DEFAULT_LITHOPHANE_TEMPLATE_BASE_PRICES); the live options override them once loaded.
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
}
const DEFAULT_PRICE_PER_CM3_CENTS = 120
const DEFAULT_ADDONS = {
  ledPuckWarmWhiteCents: 15000,
  ledPuckCoolWhiteCents: 15000,
  ledPuckRgbRemoteCents: 25000,
  woodenBaseSurchargeCents: 25000,
  baseEngravingSurchargeCents: 10000,
  premiumGiftBoxCents: 7500,
  extraPhotoCents: EXTRA_PHOTO_PRICE_CENTS,
}

/**
 * Unit price in cents. `options` is the result of fetchPhotoLampOptions()
 * ({ templates: [{ id, basePriceCents }], pricing: { pricePerCm3Cents, addOns } }); when it
 * has not loaded yet the backend defaults are used. Extra photos are never charged.
 */
export function computeUnitPriceCents({ templateId, solidVolumeCm3, designConfig, options, photoCount = SINGLE_PHOTO }) {
  const tpl = options?.templates?.find((t) => t.id === templateId)
  const basePriceCents = Number.isInteger(tpl?.basePriceCents)
    ? tpl.basePriceCents
    : DEFAULT_TEMPLATE_BASE_PRICES[templateId] ?? 79900

  const rate = options?.pricing?.pricePerCm3Cents
  const ratePerCm3 = Number.isInteger(rate) && rate >= 0 ? rate : DEFAULT_PRICE_PER_CM3_CENTS
  const volumeCents = Math.round(Math.max(0, Number(solidVolumeCm3) || 0) * ratePerCm3)

  const addOns = options?.pricing?.addOns || DEFAULT_ADDONS
  const add = (key) => addOns[key] ?? DEFAULT_ADDONS[key]
  let addOnsCents = 0

  const puck = designConfig?.lighting?.puckType
  if (puck === 'warm_white') addOnsCents += add('ledPuckWarmWhiteCents')
  else if (puck === 'cool_white') addOnsCents += add('ledPuckCoolWhiteCents')
  else if (puck === 'rgb_remote') addOnsCents += add('ledPuckRgbRemoteCents')

  if (designConfig?.base?.type === 'wooden') addOnsCents += add('woodenBaseSurchargeCents')
  if (String(designConfig?.personalization?.engravedText || '').trim().length > 0) {
    addOnsCents += add('baseEngravingSurchargeCents')
  }
  if (designConfig?.packaging?.premiumGiftBox) addOnsCents += add('premiumGiftBoxCents')

  const extraPhotoCents = Math.max(0, photoCount - 1) * add('extraPhotoCents')

  return basePriceCents + volumeCents + addOnsCents + extraPhotoCents
}

/**
 * Solid volume in cm3 of a geometry, computed the way the backend measures an uploaded STL
 * (computeSignedVolumeCm3: |sum of a.(b x c)| / 6 on float32 vertices).
 */
export function signedVolumeCm3(geometry) {
  const pos = geometry?.getAttribute?.('position')
  if (!pos) return 0
  const index = geometry.getIndex?.()
  const triangles = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3)
  const at = (i, axis) => Math.fround(axis === 0 ? pos.getX(i) : axis === 1 ? pos.getY(i) : pos.getZ(i))

  let sixTimesVolumeMm3 = 0
  for (let t = 0; t < triangles; t++) {
    const ia = index ? index.getX(t * 3) : t * 3
    const ib = index ? index.getX(t * 3 + 1) : t * 3 + 1
    const ic = index ? index.getX(t * 3 + 2) : t * 3 + 2
    const ax = at(ia, 0), ay = at(ia, 1), az = at(ia, 2)
    const bx = at(ib, 0), by = at(ib, 1), bz = at(ib, 2)
    const cx = at(ic, 0), cy = at(ic, 1), cz = at(ic, 2)
    sixTimesVolumeMm3 += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)
  }
  return Math.abs(sixTimesVolumeMm3) / 6 / 1000
}
