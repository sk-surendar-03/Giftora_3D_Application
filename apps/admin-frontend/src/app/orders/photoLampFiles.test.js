import test from 'node:test'
import assert from 'node:assert/strict'
import {
  NOT_VERIFIED_NOTICE,
  PART_LABELS,
  buildPhotoLampParts,
  describeLampCreatorDesign,
  isLampCreatorDesign,
  normalizeMeshStatus,
  overallMeshBanner,
  partFileName,
  statusBadgeClass,
} from './photoLampFiles.js'

const fullLamp = {
  id: 'cmd1234567890abc',
  hasStl: true,
  hasBaseStl: true,
  hasCapStl: true,
  hasPreview: true,
  stl: { sizeBytes: 6_000_000, triangleCount: 120000 },
  baseStl: { sizeBytes: 900_000, triangleCount: 18000 },
  capStl: { sha256: 'abc', sizeBytes: 300_000, triangleCount: 6000 },
  serverMeshCheck: {
    panel: { classification: 'NEEDS_REVIEW', openEdgeCount: 3 },
    base: { classification: 'VALID' },
    cap: { classification: 'WARNING' },
  },
  meshStatus: 'NEEDS_REVIEW',
  requiresManualReview: true,
  meshDiscrepancies: [{ part: 'panel', clientStatus: 'VALID', serverStatus: 'NEEDS_REVIEW' }],
  manufacturingPackage: { panelStl: true, baseStl: true, capStl: true, photoFiles: 1, modelledPhotoCount: 1 },
}

test('panel, base and cap are three independent, clearly labelled files', () => {
  const parts = buildPhotoLampParts(fullLamp)
  assert.deepEqual(parts.map((p) => p.key), ['panel', 'base', 'cap'])
  assert.deepEqual(parts.map((p) => p.label), [PART_LABELS.panel, PART_LABELS.base, PART_LABELS.cap])
  assert.equal(PART_LABELS.panel, 'Lamp panel (lithophane) STL')
  assert.equal(PART_LABELS.base, 'Base STL')
  assert.equal(PART_LABELS.cap, 'Top cap STL')
  assert.deepEqual(parts.map((p) => p.sizeBytes), [6_000_000, 900_000, 300_000])
  assert.deepEqual(parts.map((p) => p.meshStatus), ['NEEDS_REVIEW', 'VALID', 'WARNING'])
  assert.ok(parts.every((p) => p.available))
})

test('a missing top cap is reported as absent, not as an error', () => {
  const parts = buildPhotoLampParts({ ...fullLamp, hasCapStl: false, capStl: null, manufacturingPackage: { capStl: false } })
  const cap = parts.find((p) => p.key === 'cap')
  assert.equal(cap.available, false)
  assert.equal(cap.absentText, 'No top cap uploaded')
  assert.equal(parts.find((p) => p.key === 'panel').available, true)
})

test('older orders without any manufacturing metadata do not crash', () => {
  for (const legacy of [undefined, null, {}, { hasStl: true }]) {
    const parts = buildPhotoLampParts(legacy)
    assert.equal(parts.length, 3)
    assert.ok(parts.every((p) => p.meshStatus === null))
    const banner = overallMeshBanner(legacy)
    assert.equal(banner.status, null)
    assert.match(banner.title, /not recorded/i)
    assert.equal(banner.notVerifiedNotice, NOT_VERIFIED_NOTICE)
  }
})

test('downloaded filenames carry the order number, design id and part name', () => {
  assert.equal(partFileName('ORD-2026-0042', 'cmd1234567890abc', 'panel'), 'order-ORD-2026-0042-cmd12345-panel.stl')
  assert.equal(partFileName('ORD-2026-0042', 'cmd1234567890abc', 'base'), 'order-ORD-2026-0042-cmd12345-base.stl')
  assert.equal(partFileName('ORD-2026-0042', 'cmd1234567890abc', 'cap'), 'order-ORD-2026-0042-cmd12345-cap.stl')
  assert.equal(partFileName('ORD-1', undefined, 'assembly', '3mf'), 'order-ORD-1-assembly.3mf')
  assert.equal(partFileName('a/b\\c', 'x y', 'cap'), 'order-a-b-c-x-y-cap.stl')
  const names = new Set(['panel', 'base', 'cap'].map((p) => partFileName('O1', 'D1', p)))
  assert.equal(names.size, 3)
})

test('the banner never claims production readiness and always lists unverified features', () => {
  const cases = [
    [{ meshStatus: 'VALID' }, 'info'],
    [{ meshStatus: 'WARNING' }, 'warning'],
    [{ meshStatus: 'NEEDS_REVIEW' }, 'danger'],
    [{ meshStatus: 'INVALID' }, 'danger'],
    [{}, 'neutral'],
  ]
  for (const [lamp, tone] of cases) {
    const banner = overallMeshBanner(lamp)
    assert.equal(banner.tone, tone)
    assert.doesNotMatch(banner.title, /production[- ]ready|ready for production|passed/i)
    assert.match(banner.notVerifiedNotice, /LED cavity, cable slot, part fit/)
    assert.match(banner.notVerifiedNotice, /not production-ready/)
  }
})

test('NEEDS_REVIEW, INVALID and the manual-review flag are prominent', () => {
  assert.equal(overallMeshBanner({ meshStatus: 'NEEDS_REVIEW' }).requiresManualReview, true)
  assert.match(overallMeshBanner({ meshStatus: 'NEEDS_REVIEW' }).title, /REQUIRED/)
  assert.match(overallMeshBanner({ meshStatus: 'INVALID' }).title, /Do not manufacture/)
  // A VALID status with an explicit manual-review flag must still show the review requirement.
  const flagged = overallMeshBanner({ meshStatus: 'VALID', requiresManualReview: true })
  assert.equal(flagged.tone, 'danger')
  assert.equal(flagged.requiresManualReview, true)
})

test('server/client discrepancies are preserved and normalised', () => {
  const banner = overallMeshBanner(fullLamp)
  assert.deepEqual(banner.discrepancies, [{ part: 'panel', clientStatus: 'VALID', serverStatus: 'NEEDS_REVIEW' }])
})

test('statuses are normalised to uppercase and unknown values are ignored', () => {
  assert.equal(normalizeMeshStatus('valid'), 'VALID')
  assert.equal(normalizeMeshStatus('warnings'), 'WARNING')
  assert.equal(normalizeMeshStatus('needs_review'), 'NEEDS_REVIEW')
  assert.equal(normalizeMeshStatus('passed'), null)
  assert.equal(normalizeMeshStatus(undefined), null)
})

test('only NEEDS_REVIEW and INVALID get the alarming badge; VALID is never green', () => {
  assert.match(statusBadgeClass('INVALID'), /red/)
  assert.match(statusBadgeClass('NEEDS_REVIEW'), /red/)
  assert.match(statusBadgeClass('WARNING'), /amber/)
  assert.doesNotMatch(statusBadgeClass('VALID'), /green|emerald/)
})

const creatorLamp = {
  templateId: 'lamp_cylinder',
  solidVolumeCm3: 41.5,
  designConfig: {
    dimensions: { heightMm: 120, diameterMm: 90, minThicknessMm: 0.8, maxThicknessMm: 3.2 },
    base: { type: 'printed' },
    lighting: { puckType: 'cool_white' },
    lamp: {
      shapeId: 'cylinder',
      imageDigest: 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90',
      params: { diameterMm: 90, heightMm: 120, minThicknessMm: 0.8, maxThicknessMm: 3.2, baseEnabled: true, opening: 'bottom' },
      image: { brightness: 5, exposureStops: 0.5, invert: false, cropAspect: '3:4' },
    },
  },
}

test('lamp creator designs get shape, size, thickness, base, light and photo-settings rows', () => {
  assert.equal(isLampCreatorDesign(creatorLamp), true)
  const rows = Object.fromEntries(describeLampCreatorDesign(creatorLamp).map((r) => [r.label, r.value]))
  assert.equal(rows['Lamp creator shape'], 'Cylinder lamp')
  assert.equal(rows.Dimensions, 'Ø90 × 120 mm')
  assert.equal(rows['Lithophane thickness'], '0.8 – 3.2 mm')
  assert.equal(rows.Base, 'Printed base')
  assert.equal(rows.Light, 'Cool white LED')
  assert.match(rows['Shape settings'], /baseEnabled yes, opening bottom/)
  assert.match(rows['Photo settings'], /exposureStops 0.5/)
  assert.equal(rows['Panel Volume'], '41.5 cm³')
})

test('the admin is told the customer photo is not stored, with only a fingerprint', () => {
  const rows = Object.fromEntries(describeLampCreatorDesign(creatorLamp).map((r) => [r.label, r.value]))
  assert.match(rows['Customer photo'], /Not stored/)
  assert.match(rows['Customer photo'], /a1b2c3d4e5f6/)
  assert.doesNotMatch(rows['Customer photo'], /0718293a4b5c6d7e8f90a1b2/)
})

test('original Photo Lamp designs and missing data are untouched', () => {
  assert.deepEqual(describeLampCreatorDesign({ templateId: 'cylinder', designConfig: {} }), [])
  assert.deepEqual(describeLampCreatorDesign(null), [])
  assert.equal(isLampCreatorDesign({ templateId: 'rectangle' }), false)
  const minimal = describeLampCreatorDesign({ templateId: 'lamp_heart' })
  assert.equal(minimal[0].value, 'Heart lamp')
})
