// Pure helpers for the Photo Lamp manufacturing package shown on the admin order screen.
// Kept free of React/DOM so they can be tested with `node --test`.

export const NOT_VERIFIED_NOTICE =
  'Physical features not verified: LED cavity, cable slot, part fit. An accepted order is not production-ready.'

export const MESH_STATUSES = ['VALID', 'WARNING', 'NEEDS_REVIEW', 'INVALID']

export const PART_LABELS = {
  panel: 'Lamp panel (lithophane) STL',
  base: 'Base STL',
  cap: 'Top cap STL',
}

export function normalizeMeshStatus(value) {
  if (typeof value !== 'string') return null
  const upper = value.trim().toUpperCase()
  if (upper === 'WARNINGS') return 'WARNING'
  return MESH_STATUSES.includes(upper) ? upper : null
}

function safeSegment(value) {
  return String(value ?? '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

// order-<orderNumber>-<design id (first 8)>-<part>.stl
export function partFileName(orderNumber, designId, part, extension = 'stl') {
  const segments = ['order', safeSegment(orderNumber) || 'unknown']
  const design = safeSegment(designId).slice(0, 8)
  if (design) segments.push(design)
  segments.push(part)
  return `${segments.join('-')}.${extension}`
}

function partMeshStatus(lithophane, part) {
  const entry = lithophane?.serverMeshCheck?.[part]
  if (!entry) return null
  if (typeof entry === 'string') return normalizeMeshStatus(entry)
  return normalizeMeshStatus(entry.classification ?? entry.status)
}

// The three downloadable files of a lamp, each described independently.
export function buildPhotoLampParts(lithophane) {
  const lp = lithophane || {}
  const pkg = lp.manufacturingPackage || {}
  const capUploaded = Boolean(lp.hasCapStl || lp.capStl?.sha256 || pkg.capStl)

  return [
    {
      key: 'panel',
      label: PART_LABELS.panel,
      available: Boolean(lp.hasStl),
      sizeBytes: lp.stl?.sizeBytes ?? null,
      triangleCount: lp.stl?.triangleCount ?? null,
      meshStatus: partMeshStatus(lp, 'panel'),
      absentText: 'Panel STL not stored',
    },
    {
      key: 'base',
      label: PART_LABELS.base,
      available: Boolean(lp.hasBaseStl || lp.baseStlFile || pkg.baseStl),
      sizeBytes: lp.baseStl?.sizeBytes ?? null,
      triangleCount: lp.baseStl?.triangleCount ?? null,
      meshStatus: partMeshStatus(lp, 'base'),
      absentText: 'No base STL uploaded',
    },
    {
      key: 'cap',
      label: PART_LABELS.cap,
      available: capUploaded,
      sizeBytes: lp.capStl?.sizeBytes ?? null,
      triangleCount: lp.capStl?.triangleCount ?? null,
      meshStatus: partMeshStatus(lp, 'cap'),
      absentText: 'No top cap uploaded',
    },
  ]
}

// Overall banner. Wording never says "ready": even a VALID mesh only means the
// topology check passed, and the physical features are always listed as unverified.
export function overallMeshBanner(lithophane) {
  const status = normalizeMeshStatus(lithophane?.meshStatus ?? lithophane?.meshValidation?.status)
  const manualReview = lithophane?.requiresManualReview === true
  const discrepancies = Array.isArray(lithophane?.meshDiscrepancies) ? lithophane.meshDiscrepancies : []

  let tone = 'neutral'
  let title = 'Mesh check not recorded (older order). Inspect the files manually.'
  if (status === 'INVALID') {
    tone = 'danger'
    title = 'Mesh INVALID. Do not manufacture these files.'
  } else if (status === 'NEEDS_REVIEW') {
    tone = 'danger'
    title = 'Manual engineering review REQUIRED before production.'
  } else if (status === 'WARNING') {
    tone = 'warning'
    title = 'Mesh check recorded warnings. Review before production.'
  } else if (status === 'VALID') {
    tone = 'info'
    title = 'Mesh topology check: VALID (topology only, not a production approval).'
  }
  if (manualReview && status !== 'NEEDS_REVIEW' && status !== 'INVALID') {
    tone = 'danger'
    title = 'Manual engineering review REQUIRED before production.'
  }

  return {
    status,
    tone,
    title,
    requiresManualReview: manualReview || status === 'NEEDS_REVIEW',
    discrepancies: discrepancies.map((d) => ({
      part: d.part,
      clientStatus: normalizeMeshStatus(d.clientStatus),
      serverStatus: normalizeMeshStatus(d.serverStatus),
    })),
    notVerifiedNotice: NOT_VERIFIED_NOTICE,
  }
}

const LAMP_SHAPE_LABELS = {
  lamp_flat: 'Flat lithophane',
  lamp_frame: 'Photo frame lamp',
  lamp_cylinder: 'Cylinder lamp',
  lamp_box: 'Box lamp',
  lamp_arc: 'Arc lamp',
  lamp_polygon: 'Polygon lamp',
  lamp_lampshade: 'Lampshade',
  lamp_ball: 'Ball lamp',
  lamp_ornament: 'Ornament',
  lamp_heart: 'Heart lamp',
}

const LED_LABELS = { warm_white: 'Warm white LED', cool_white: 'Cool white LED', rgb_remote: 'RGB LED with remote', none: 'No LED' }
const BASE_LABELS = { printed: 'Printed base', wooden: 'Wooden base', none: 'No base' }
const MAX_PARAM_ROWS = 24

export function isLampCreatorDesign(lithophane) {
  return typeof lithophane?.templateId === 'string' && lithophane.templateId.startsWith('lamp_')
}

function formatValue(value) {
  if (typeof value === 'boolean') return value ? 'yes' : 'no'
  return String(value)
}

// Rows describing a Lithophane Lamp Creator design for the admin order screen. Returns [] for
// designs from the original Photo Lamp so that screen is unchanged. The customer's photo is never
// stored for these designs; only a fingerprint of the edited image is kept.
export function describeLampCreatorDesign(lithophane) {
  if (!isLampCreatorDesign(lithophane)) return []
  const cfg = lithophane.designConfig && typeof lithophane.designConfig === 'object' ? lithophane.designConfig : {}
  const lamp = cfg.lamp && typeof cfg.lamp === 'object' ? cfg.lamp : {}
  const params = lamp.params && typeof lamp.params === 'object' ? lamp.params : {}
  const image = lamp.image && typeof lamp.image === 'object' ? lamp.image : {}
  const dims = cfg.dimensions || {}

  const rows = [
    { label: 'Lamp creator shape', value: LAMP_SHAPE_LABELS[lithophane.templateId] || lithophane.templateId },
  ]
  const diameter = params.diameterMm ?? dims.diameterMm
  const width = params.widthMm ?? dims.widthMm
  const height = params.heightMm ?? dims.heightMm
  if (diameter && height) rows.push({ label: 'Dimensions', value: `Ø${diameter} × ${height} mm` })
  else if (width && height) rows.push({ label: 'Dimensions', value: `${width} × ${height} mm` })
  if (dims.minThicknessMm && dims.maxThicknessMm) {
    rows.push({ label: 'Lithophane thickness', value: `${dims.minThicknessMm} – ${dims.maxThicknessMm} mm` })
  }
  if (BASE_LABELS[cfg.base?.type]) rows.push({ label: 'Base', value: BASE_LABELS[cfg.base.type] })
  if (LED_LABELS[cfg.lighting?.puckType]) rows.push({ label: 'Light', value: LED_LABELS[cfg.lighting.puckType] })

  const skip = new Set(['widthMm', 'heightMm', 'diameterMm', 'minThicknessMm', 'maxThicknessMm'])
  const extra = Object.entries(params)
    .filter(([key]) => !skip.has(key))
    .slice(0, MAX_PARAM_ROWS)
    .map(([key, value]) => `${key} ${formatValue(value)}`)
  if (extra.length > 0) rows.push({ label: 'Shape settings', value: extra.join(', ') })

  const tone = ['brightness', 'contrast', 'exposureStops', 'gamma', 'invert', 'rotationDeg', 'zoom', 'cropAspect']
    .filter((key) => image[key] !== undefined)
    .map((key) => `${key} ${formatValue(image[key])}`)
  if (tone.length > 0) rows.push({ label: 'Photo settings', value: tone.join(', ') })

  rows.push({
    label: 'Customer photo',
    value: lamp.imageDigest
      ? `Not stored (privacy). Fingerprint ${String(lamp.imageDigest).slice(0, 12)}`
      : 'Not stored (privacy)',
  })
  if (lithophane.solidVolumeCm3 !== undefined && lithophane.solidVolumeCm3 !== null) {
    rows.push({ label: 'Panel Volume', value: `${lithophane.solidVolumeCm3} cm³` })
  }
  return rows
}

export function statusBadgeClass(status) {
  switch (normalizeMeshStatus(status)) {
    case 'INVALID':
    case 'NEEDS_REVIEW':
      return 'bg-red-500/15 text-red-600 border-red-500/40'
    case 'WARNING':
      return 'bg-amber-500/15 text-amber-600 border-amber-500/40'
    case 'VALID':
      return 'bg-soft text-ink border-line'
    default:
      return 'bg-soft text-muted border-line'
  }
}
