import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// Safety: never let these tests reach a real database or the repo's storage.
process.env.DATABASE_URL = 'mysql://test:test@127.0.0.1:1/none'
process.env.STORAGE_LOCAL_DIR = mkdtempSync(path.join(os.tmpdir(), 'photolamp-p1-'))

const { HttpError } = await import('../src/utils/httpError.js')
const options = await import('../src/modules/lithophaneDesigner/lithophaneDesignOptions.js')
const { validateLithophaneDesignInput } = await import('../src/modules/lithophaneDesigner/lithophaneDesignValidator.js')
const service = await import('../src/modules/lithophaneDesigner/lithophaneDesignService.js')
const { analyzeBinaryStlTopology } = await import('../src/modules/lithophaneDesigner/meshTopology.js')
const { validateBinaryStl } = await import('../src/modules/customizer/stlValidator.js')
const { makeBoxStl } = await import('./helpers.js')

const { priceForLithophane, LITHOPHANE_TEMPLATES, DEFAULT_LITHOPHANE_ADDON_PRICES, buildPublicOptions } = options
const { createLithophaneDesign, storeStl, storeBaseStl, storeCapStl, toPublicLithophaneDesign } = service

const USER = 'user_1'
const rejects400 = (re) => (err) => err instanceof HttpError && err.status === 400 && re.test(err.message)

function photo(slot, extra = {}) {
  return { slotIndex: slot, photoKey: `photo-lamp-photos/${USER}/p${slot}.jpg`, width: 1200, height: 1600, ...extra }
}

function input(templateId = 'cylinder', photos = [photo(0)], extra = {}) {
  return {
    templateId,
    title: 'Test lamp',
    photoKeys: photos,
    designConfig: { dimensions: { heightMm: 120, diameterMm: 90, minThicknessMm: 0.8, maxThicknessMm: 3.2 } },
    ...extra,
  }
}

function makeDeps(existingKeys = []) {
  const rows = new Map()
  let n = 0
  const files = new Map(existingKeys.map((k) => [k, Buffer.from('x')]))
  const byHash = (userId, hash) => [...rows.values()].find((r) => r.userId === userId && r.paramsHash === hash) ?? null
  return {
    rows,
    files,
    prisma: {
      lithophaneDesign: {
        findUnique: async ({ where }) =>
          where.id ? rows.get(where.id) ?? null : where.userId_paramsHash ? byHash(where.userId_paramsHash.userId, where.userId_paramsHash.paramsHash) : null,
        create: async ({ data }) => {
          const row = {
            id: `design_${++n}`, status: 'PENDING', stlKey: null, stlSha256: null, baseStlKey: null, previewKey: null,
            solidVolumeCm3: null, createdAt: new Date(), ...data,
          }
          rows.set(row.id, row)
          return row
        },
        update: async ({ where, data }) => {
          const row = rows.get(where.id)
          Object.assign(row, data)
          return row
        },
      },
    },
    storage: {
      put: async (key, buf) => { files.set(key, buf) },
      get: async (key) => files.get(key),
      exists: async (key) => files.has(key),
    },
    pricingConfig: null,
  }
}

// Closed, outward-wound box subdivided into n x n quads per face (12 * n^2 triangles).
function gridBoxStl({ n = 4, x = 60, y = 40, z = 10, drop = 0 } = {}) {
  const tris = []
  const quad = (p, u, v, flip) => {
    for (let i = 0; i < n; i += 1) {
      for (let j = 0; j < n; j += 1) {
        const a = [p[0] + (u[0] * i) / n + (v[0] * j) / n, p[1] + (u[1] * i) / n + (v[1] * j) / n, p[2] + (u[2] * i) / n + (v[2] * j) / n]
        const b = [a[0] + u[0] / n, a[1] + u[1] / n, a[2] + u[2] / n]
        const c = [b[0] + v[0] / n, b[1] + v[1] / n, b[2] + v[2] / n]
        const d = [a[0] + v[0] / n, a[1] + v[1] / n, a[2] + v[2] / n]
        if (flip) { tris.push([a, c, b], [a, d, c]) } else { tris.push([a, b, c], [a, c, d]) }
      }
    }
  }
  quad([0, 0, 0], [x, 0, 0], [0, y, 0], true)
  quad([0, 0, z], [x, 0, 0], [0, y, 0], false)
  quad([0, 0, 0], [x, 0, 0], [0, 0, z], false)
  quad([0, y, 0], [x, 0, 0], [0, 0, z], true)
  quad([0, 0, 0], [0, y, 0], [0, 0, z], true)
  quad([x, 0, 0], [0, y, 0], [0, 0, z], false)
  const kept = tris.slice(0, tris.length - drop)
  const buffer = Buffer.alloc(84 + kept.length * 50)
  buffer.writeUInt32LE(kept.length, 80)
  kept.forEach((tri, i) => {
    tri.forEach((vertex, v) => vertex.forEach((value, axis) => buffer.writeFloatLE(value, 84 + i * 50 + 12 + v * 12 + axis * 4)))
  })
  return buffer
}

describe('billing: extra-photo fee follows the verified modelled count', () => {
  it('uploaded-but-unmodelled photos are never charged', () => {
    for (const t of LITHOPHANE_TEMPLATES.filter((x) => x.photoCount >= 3)) {
      const photos = [photo(0), photo(1), photo(2)]
      const one = validateLithophaneDesignInput(input(t.id, [photo(0)]), { userId: USER })
      const threeUploadedOneModelled = validateLithophaneDesignInput(input(t.id, photos), { userId: USER })
      assert.equal(threeUploadedOneModelled.designConfig.modelledPhotoCount, 1)
      assert.equal(threeUploadedOneModelled.designConfig.uploadedPhotoCount, 3)
      assert.equal(
        priceForLithophane(t.id, 70, threeUploadedOneModelled.designConfig),
        priceForLithophane(t.id, 70, one.designConfig)
      )
    }
  })

  it('raising the modelled count to 3 charges two extra photos (future multi-face mapping)', () => {
    const photos = [photo(0, { modelled: true }), photo(1, { modelled: true }), photo(2, { modelled: true })]
    const three = validateLithophaneDesignInput(input('carousel_3', photos, { photoCount: 3 }), { userId: USER })
    assert.equal(three.designConfig.modelledPhotoCount, 3)
    const base = priceForLithophane('carousel_3', 70, { ...three.designConfig, modelledPhotoCount: 1 })
    assert.equal(priceForLithophane('carousel_3', 70, three.designConfig), base + 2 * DEFAULT_LITHOPHANE_ADDON_PRICES.extraPhotoCents)
    // admin-configurable fee
    assert.equal(
      priceForLithophane('carousel_3', 70, three.designConfig, { addOns: { extraPhotoCents: 5000 } }),
      base + 2 * 5000
    )
  })

  it('rejects a modelled count that contradicts the photo flags, slots or template', () => {
    const flagged = [photo(0, { modelled: true }), photo(1, { modelled: false }), photo(2, { modelled: false })]
    assert.throws(() => validateLithophaneDesignInput(input('carousel_3', flagged, { photoCount: 3 }), { userId: USER }), rejects400(/does not match/))
    assert.throws(() => validateLithophaneDesignInput(input('carousel_3', [photo(0)], { photoCount: 3 }), { userId: USER }), rejects400(/larger than the number of uploaded/))
    assert.throws(() => validateLithophaneDesignInput(input('carousel_3', [photo(0, { modelled: false })]), { userId: USER }), rejects400(/At least one photo/))
    assert.throws(() => validateLithophaneDesignInput(input('carousel_3', [photo(0), photo(0)]), { userId: USER }), rejects400(/more than once/))
    assert.throws(() => validateLithophaneDesignInput(input('carousel_3', [photo(3)]), { userId: USER }), rejects400(/out of range/))
  })

  it('designs stored before the field existed price as one photo; public options expose the fee', () => {
    assert.equal(priceForLithophane('cylinder', 70, { lighting: { puckType: 'none' } }), 88300)
    assert.equal(buildPublicOptions().pricing.extraPhotoCents, 2500)
  })

  it('price table: before/after per template (volume 70 cm3, no add-ons)', () => {
    const rows = LITHOPHANE_TEMPLATES.map((t) => {
      const single = priceForLithophane(t.id, 70, { modelledPhotoCount: 1 })
      const threeUploadedOneModelled = priceForLithophane(t.id, 70, { modelledPhotoCount: 1, uploadedPhotoCount: 3 })
      const threeModelled = priceForLithophane(t.id, 70, { modelledPhotoCount: 3 })
      return `${t.id.padEnd(11)} 1 photo ${single / 100} | 3 uploaded/1 modelled ${threeUploadedOneModelled / 100} | 3 modelled ${threeModelled / 100}`
    })
    console.log(rows.join('\n'))
    // 9 original archetypes + 10 Lithophane Lamp Creator templates.
    assert.equal(rows.length, 19)
  })
})

describe('photo adjustments, print settings and the design hash', () => {
  const adjustments = {
    brightness: 12, contrast: 30, gamma: 1.4, sharpness: 40, grayscale: false, invertTones: true, denoise: true,
    rotation: 90, flipH: true, flipV: false, cropAspect: '3:4', zoom: 1.5, panX: -20, panY: 10,
  }

  it('accepts and persists every frontend adjustment key exactly', () => {
    const out = validateLithophaneDesignInput(input('cylinder', [photo(0, { adjustments })]), { userId: USER })
    assert.deepEqual(out.photoKeys[0].adjustments, adjustments)
  })

  it('fills defaults for missing keys and maps the legacy invert key', () => {
    const out = validateLithophaneDesignInput(input('cylinder', [photo(0, { adjustments: { contrast: 5, invert: true } })]), { userId: USER })
    assert.equal(out.photoKeys[0].adjustments.invertTones, true)
    assert.equal(out.photoKeys[0].adjustments.brightness, 0)
    assert.equal(out.photoKeys[0].adjustments.cropAspect, 'free')
  })

  it('rejects out-of-range or malformed adjustments instead of silently clamping', () => {
    const bad = (a) => () => validateLithophaneDesignInput(input('cylinder', [photo(0, { adjustments: a })]), { userId: USER })
    assert.throws(bad({ brightness: 500 }), rejects400(/brightness/))
    assert.throws(bad({ gamma: 9 }), rejects400(/gamma/))
    assert.throws(bad({ zoom: 0.2 }), rejects400(/zoom/))
    assert.throws(bad({ rotation: 45 }), rejects400(/rotation/))
    assert.throws(bad({ cropAspect: '2:1' }), rejects400(/cropAspect/))
    assert.throws(bad({ flipH: 'yes' }), rejects400(/flipH/))
    assert.throws(bad({ contrast: '10' }), rejects400(/contrast/))
    assert.throws(() => validateLithophaneDesignInput(input('cylinder', [photo(0, { crop: { x: 0, y: 0, width: 5000, height: 10 } })]), { userId: USER }), rejects400(/crop/))
  })

  it('different adjustments, resolution or print settings produce different hashes; same input is stable', () => {
    const h = (photos, extra) => validateLithophaneDesignInput(input('cylinder', photos, extra), { userId: USER }).paramsHash
    const base = h([photo(0, { adjustments })])
    assert.equal(base, h([photo(0, { adjustments })]))
    assert.notEqual(base, h([photo(0, { adjustments: { ...adjustments, contrast: 31 } })]))
    assert.notEqual(h([photo(0)], { printSettings: { samplingResolution: 'low' } }), h([photo(0)], { printSettings: { samplingResolution: 'high' } }))
    assert.notEqual(h([photo(0)]), h([photo(0)], { printSettings: { samplingResolution: 'high' } }))
    assert.notEqual(h([photo(0)], { printSettings: { samplingResolution: 'high' } }), h([photo(0)], { printSettings: { samplingResolution: 'high', smoothingRadius: 2 } }))
    assert.throws(() => h([photo(0)], { printSettings: { samplingResolution: 'extreme' } }), rejects400(/samplingResolution/))
  })

  it("rejects another customer's photo", () => {
    const other = [{ slotIndex: 0, photoKey: 'photo-lamp-photos/someone_else/x.jpg' }]
    assert.throws(() => validateLithophaneDesignInput(input('cylinder', other), { userId: USER }), rejects400(/does not belong/))
  })

  it('persists adjustments inside the saved design', async () => {
    const deps = makeDeps([`photo-lamp-photos/${USER}/p0.jpg`])
    const { design } = await createLithophaneDesign(USER, input('cylinder', [photo(0, { adjustments })]), deps)
    assert.deepEqual(design.photoKeys[0].adjustments, adjustments)
    assert.equal(design.photoKeys[0].modelled, true)
  })

  it('refuses a design that references a photo missing from storage', async () => {
    const deps = makeDeps([])
    await assert.rejects(() => createLithophaneDesign(USER, input(), deps), rejects400(/not found/))
  })
})

describe('re-ordering the identical design is idempotent', () => {
  it('returns the same design row (no duplicate) and succeeds when a byte-different STL is re-uploaded', async () => {
    const deps = makeDeps([`photo-lamp-photos/${USER}/p0.jpg`])
    const first = await createLithophaneDesign(USER, input(), deps)
    const second = await createLithophaneDesign(USER, input(), deps)
    assert.equal(first.created, true)
    assert.equal(second.created, false)
    assert.equal(second.design.id, first.design.id)
    assert.equal(deps.rows.size, 1)

    const stlA = gridBoxStl({ n: 3 })
    const ready = await storeStl(USER, first.design.id, stlA, undefined, deps)
    assert.equal(ready.status, 'READY')

    const stlB = gridBoxStl({ n: 3, x: 60.001 }) // regenerated, byte-different file
    const again = await storeStl(USER, first.design.id, stlB, undefined, deps)
    assert.equal(again.status, 'READY')
    assert.equal(again.stlSha256, ready.stlSha256)

    await assert.rejects(() => storeStl(USER, first.design.id, Buffer.from('garbage'), undefined, deps), (e) => e instanceof HttpError && e.status === 400)
  })
})

describe('mesh validation report and server-side check', () => {
  const report = (status, extra = {}) => ({
    status, openEdgeCount: 0, nonManifoldEdgeCount: 0, degenerateTriangleCount: 0, triangleCount: 1200, issues: [], ...extra,
  })
  const depsWithPhoto = () => makeDeps([`photo-lamp-photos/${USER}/p0.jpg`])

  it('VALID and WARNING proceed and the whole report (with issues) is persisted', async () => {
    const deps = depsWithPhoto()
    const issues = [{ code: 'THIN_WALL', severity: 'warning', message: 'thin wall', count: 4 }]
    const { design } = await createLithophaneDesign(USER, input('cylinder', [photo(0)], { meshValidation: report('WARNING', { issues, degenerateTriangleCount: 3 }) }), deps)
    assert.equal(design.designConfig.meshValidation.status, 'WARNING')
    assert.deepEqual(design.designConfig.meshValidation.issues, issues)
    assert.equal(design.designConfig.meshValidation.degenerateTriangleCount, 3)
    assert.equal(design.designConfig.requiresManualReview, false)
  })

  it('NEEDS_REVIEW is accepted only with requiresManualReview:true and is stored flagged', async () => {
    const deps = depsWithPhoto()
    await assert.rejects(() => createLithophaneDesign(USER, input('cylinder', [photo(0)], { meshValidation: report('NEEDS_REVIEW', { openEdgeCount: 6 }) }), deps), rejects400(/manual engineering review/))
    const { design } = await createLithophaneDesign(USER, input('cylinder', [photo(0)], { meshValidation: report('NEEDS_REVIEW', { openEdgeCount: 6 }), requiresManualReview: true }), deps)
    assert.equal(design.designConfig.requiresManualReview, true)
    assert.equal(design.designConfig.meshValidation.status, 'NEEDS_REVIEW')
  })

  it('INVALID is rejected and nothing is stored', async () => {
    const deps = depsWithPhoto()
    await assert.rejects(() => createLithophaneDesign(USER, input('cylinder', [photo(0)], { meshValidation: report('INVALID', { openEdgeCount: 900 }), requiresManualReview: true }), deps), rejects400(/cannot be ordered/))
    assert.equal(deps.rows.size, 0)
  })

  it('rejects malformed reports', () => {
    const v = (m) => () => validateLithophaneDesignInput(input('cylinder', [photo(0)], { meshValidation: m }), { userId: USER })
    assert.throws(v({ ...report('PASSED') }), rejects400(/status/))
    assert.throws(v({ ...report('VALID'), openEdgeCount: -1 }), rejects400(/openEdgeCount/))
    assert.throws(v({ ...report('VALID'), triangleCount: 1.5 }), rejects400(/triangleCount/))
    assert.throws(v({ ...report('VALID'), issues: 'none' }), rejects400(/issues/))
  })

  it('topology analysis: closed mesh is VALID, a missing triangle is open edges', () => {
    const closed = analyzeBinaryStlTopology(makeBoxStl())
    assert.equal(closed.status, 'VALID')
    assert.equal(closed.openEdgeCount, 0)
    const holed = analyzeBinaryStlTopology(gridBoxStl({ n: 6, drop: 1 }))
    assert.equal(holed.status, 'NEEDS_REVIEW') // a small repairable gap: same verdict as the browser validator
    assert.equal(holed.openEdgeCount, 3)
    assert.equal(analyzeBinaryStlTopology(Buffer.from('nope')).status, 'INVALID') // unreadable: fails closed, never skipped
  })

  it('a client VALID claim never overrides the backend check: worse status and discrepancy are stored', async () => {
    const deps = depsWithPhoto()
    const { design } = await createLithophaneDesign(USER, input('cylinder', [photo(0)], { meshValidation: report('VALID') }), deps)
    // one missing triangle in a large mesh: a small defect (NEEDS_REVIEW), not severe
    const stl = gridBoxStl({ n: 40, drop: 1 })
    const ready = await storeStl(USER, design.id, stl, undefined, deps)
    assert.equal(ready.designConfig.meshValidation.status, 'VALID')
    assert.equal(ready.designConfig.meshStatus, 'NEEDS_REVIEW')
    assert.equal(ready.designConfig.requiresManualReview, true)
    assert.deepEqual(ready.designConfig.meshDiscrepancies, [{ part: 'panel', clientStatus: 'VALID', serverStatus: 'NEEDS_REVIEW' }])
    assert.equal(ready.designConfig.serverMeshCheck.panel.openEdgeCount, 3)
    const admin = toPublicLithophaneDesign(ready, { admin: true })
    assert.equal(admin.meshStatus, 'NEEDS_REVIEW')
    assert.equal(admin.requiresManualReview, true)
    assert.equal(admin.manufacturingPackage.panelStl, true)
    assert.ok(admin.manufacturingPackage.notVerified.includes('led-cavity'))
    const customer = toPublicLithophaneDesign(ready)
    assert.equal(customer.designConfig.serverMeshCheck, undefined)
  })

  it('a severely invalid uploaded STL is rejected and never marked READY', async () => {
    const deps = depsWithPhoto()
    const { design } = await createLithophaneDesign(USER, input('cylinder', [photo(0)], { meshValidation: report('VALID') }), deps)
    await assert.rejects(() => storeStl(USER, design.id, gridBoxStl({ n: 2, x: 60, y: 40, z: 10, drop: 24 }), undefined, deps), rejects400(/open or broken surfaces/))
    assert.equal(deps.rows.get(design.id).status, 'PENDING')
    assert.equal(deps.files.size, 1) // only the photo; the bad STL was not stored
  })

  it('a clean closed STL is VALID with no review flag', async () => {
    const deps = depsWithPhoto()
    const { design } = await createLithophaneDesign(USER, input('cylinder', [photo(0)], { meshValidation: report('VALID') }), deps)
    const ready = await storeStl(USER, design.id, gridBoxStl({ n: 5 }), undefined, deps)
    assert.equal(ready.designConfig.meshStatus, 'VALID')
    assert.equal(ready.designConfig.requiresManualReview, false)
    assert.equal(ready.designConfig.meshDiscrepancies, undefined)
  })
})

describe('STL sizes for four-sided and hexagonal lamps; limits', () => {
  for (const [label, grid, minMb, maxMb] of [['four-sided (~6 MB)', 103, 5.5, 7], ['hexagonal (~10 MB)', 133, 9.5, 11]]) {
    it(`accepts a ${label} binary STL and the server mesh check completes`, async () => {
      const deps = makeDeps([`photo-lamp-photos/${USER}/p0.jpg`])
      const { design } = await createLithophaneDesign(USER, input('prism_4', [photo(0)]), deps)
      const stl = gridBoxStl({ n: grid, x: 70, y: 120, z: 70 })
      const mb = stl.length / (1024 * 1024)
      assert.ok(mb >= minMb && mb <= maxMb, `size ${mb.toFixed(2)} MB`)
      assert.ok(validateBinaryStl(stl).triangleCount === 12 * grid * grid)
      const ready = await storeStl(USER, design.id, stl, undefined, deps)
      assert.equal(ready.status, 'READY')
      assert.equal(ready.designConfig.serverMeshCheck.panel.status, 'VALID')
      assert.equal(ready.stlSizeBytes, stl.length)
    })
  }

  it('rejects an STL over 1,000,000 triangles (about 50 MB) with a clear error', () => {
    const tooMany = Buffer.alloc(84 + 50 * 1_000_001)
    tooMany.writeUInt32LE(1_000_001, 80)
    assert.throws(() => validateBinaryStl(tooMany), rejects400(/unsupported number of triangles/))
    const truncated = Buffer.alloc(84 + 50 * 10)
    truncated.writeUInt32LE(20, 80)
    assert.throws(() => validateBinaryStl(truncated), rejects400(/corrupted/))
  })

  it('analysis never skips: a 450,000-triangle file is measured (the old 400,000 skip budget is gone)', () => {
    const big = Buffer.alloc(84 + 50 * 450_000)
    big.writeUInt32LE(450_000, 80)
    const result = analyzeBinaryStlTopology(big)
    assert.notEqual(result.status, 'SKIPPED')
    assert.equal(result.triangleCount, 450_000)
    assert.equal(result.status, 'INVALID') // all-zero triangles: collapsed, no volume, wrong scale
  })
})

describe('optional top-cap STL (no schema change)', () => {
  it('stores cap metadata in designConfig, hides it from customers, serves it to admin only via the service', async () => {
    const deps = makeDeps([`photo-lamp-photos/${USER}/p0.jpg`])
    const { design } = await createLithophaneDesign(USER, input(), deps)
    await storeStl(USER, design.id, gridBoxStl({ n: 4 }), undefined, deps)
    const cap = gridBoxStl({ n: 3, x: 50, y: 50, z: 6 })
    const updated = await storeCapStl(USER, design.id, cap, undefined, deps)
    assert.ok(updated.designConfig.capStl.sha256)
    assert.equal(updated.designConfig.serverMeshCheck.cap.status, 'VALID')
    assert.equal(toPublicLithophaneDesign(updated).hasCapStl, true)
    assert.equal(toPublicLithophaneDesign(updated).designConfig.capStl, undefined)
    assert.equal(toPublicLithophaneDesign(updated, { admin: true }).manufacturingPackage.capStl, true)
    assert.ok([...deps.files.keys()].some((k) => k.includes('/cap_') && k.endsWith('.stl')))

    // re-upload of a byte-different cap keeps the first (idempotent)
    const again = await storeCapStl(USER, design.id, gridBoxStl({ n: 3, x: 50.5, y: 50, z: 6 }), undefined, deps)
    assert.equal(again.designConfig.capStl.sha256, updated.designConfig.capStl.sha256)
    await assert.rejects(() => storeCapStl(USER, design.id, Buffer.from('bad'), undefined, deps), (e) => e instanceof HttpError && e.status === 400)
  })

  it('base STL is checked by the server too and a broken base is rejected', async () => {
    const deps = makeDeps([`photo-lamp-photos/${USER}/p0.jpg`])
    const { design } = await createLithophaneDesign(USER, input(), deps)
    const ok = await storeBaseStl(USER, design.id, gridBoxStl({ n: 4 }), undefined, deps)
    assert.equal(ok.designConfig.serverMeshCheck.base.status, 'VALID')
    await assert.rejects(() => storeBaseStl(USER, design.id, gridBoxStl({ n: 2, drop: 24 }), undefined, deps), rejects400(/open or broken surfaces/))
  })
})
