import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, existsSync, readdirSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// Safety: never reach a real database or the repo's storage.
process.env.DATABASE_URL = 'mysql://test:test@127.0.0.1:1/none'
const STORAGE_DIR = mkdtempSync(path.join(os.tmpdir(), 'lamp-creator-'))
process.env.STORAGE_LOCAL_DIR = STORAGE_DIR

const { HttpError } = await import('../src/utils/httpError.js')
const options = await import('../src/modules/lithophaneDesigner/lithophaneDesignOptions.js')
const { validateLithophaneDesignInput } = await import('../src/modules/lithophaneDesigner/lithophaneDesignValidator.js')
const service = await import('../src/modules/lithophaneDesigner/lithophaneDesignService.js')
const { analyzeBinaryStlTopology } = await import('../src/modules/lithophaneDesigner/meshTopology.js')

const {
  LITHOPHANE_TEMPLATES,
  DEFAULT_LITHOPHANE_TEMPLATE_BASE_PRICES,
  buildPublicOptions,
  priceForLithophane,
  isLampCreatorTemplate,
} = options
const { createLithophaneDesign, storeStl, storeBaseStl, storeCapStl, toPublicLithophaneDesign } = service

const USER = 'user_lamp'
const DIGEST = 'a'.repeat(64)
const rejects400 = (re) => (err) => err instanceof HttpError && err.status === 400 && re.test(err.message)

const LAMP_SHAPES = ['flat', 'frame', 'cylinder', 'box', 'arc', 'polygon', 'lampshade', 'ball', 'ornament', 'heart']
const EXISTING_IDS = ['cylinder', 'rectangle', 'prism_4', 'heart', 'curved', 'moon', 'lantern_6', 'medallion', 'carousel_3']

function lampInput(shapeId = 'cylinder', overrides = {}) {
  const { lamp: lampOverride, designConfig: cfgOverride, ...rest } = overrides
  return {
    title: 'Lamp creator test',
    templateId: `lamp_${shapeId}`,
    designConfig: {
      base: { type: 'printed' },
      lighting: { puckType: 'warm_white' },
      lamp: {
        shapeId,
        imageDigest: DIGEST,
        params: { widthMm: 100, heightMm: 120, minThicknessMm: 0.8, maxThicknessMm: 3.2, baseEnabled: true, opening: 'bottom' },
        image: { brightness: 5, contrast: 10, exposureStops: 0.5, gamma: 1, zoom: 1.2, rotationDeg: 90, cropAspect: '3:4' },
        generatorVersion: '1.0.0',
        ...(lampOverride ?? {}),
      },
      ...(cfgOverride ?? {}),
    },
    ...rest,
  }
}

function makeDeps() {
  const rows = new Map()
  let n = 0
  const files = new Map()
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
            id: `lamp_design_${++n}`, status: 'PENDING', stlKey: null, stlSha256: null, baseStlKey: null, previewKey: null,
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

describe('lamp creator templates', () => {
  it('has a template for each of the ten shapes with a unique, non-colliding id', () => {
    const ids = LITHOPHANE_TEMPLATES.map((t) => t.id)
    assert.equal(new Set(ids).size, ids.length, 'template ids must be unique')
    for (const shape of LAMP_SHAPES) {
      const t = LITHOPHANE_TEMPLATES.find((x) => x.id === `lamp_${shape}`)
      assert.ok(t, `missing template lamp_${shape}`)
      assert.equal(t.family, 'lamp-creator')
      assert.equal(t.shapeId, shape)
      assert.equal(t.photoCount, 1)
      assert.ok(isLampCreatorTemplate(t.id))
    }
    for (const id of EXISTING_IDS) assert.ok(!isLampCreatorTemplate(id), `${id} is not a lamp creator template`)
  })

  it('every existing Photo Lamp template is unchanged', () => {
    const prices = { cylinder: 79900, rectangle: 69900, prism_4: 99900, heart: 84900, curved: 74900, moon: 109900, lantern_6: 129900, medallion: 59900, carousel_3: 139900 }
    for (const [id, cents] of Object.entries(prices)) assert.equal(DEFAULT_LITHOPHANE_TEMPLATE_BASE_PRICES[id], cents)
  })

  it('placeholder prices equal the nearest existing template (owner review required)', () => {
    const nearest = {
      lamp_flat: 'rectangle', lamp_frame: 'rectangle', lamp_cylinder: 'cylinder', lamp_box: 'prism_4', lamp_arc: 'curved',
      lamp_polygon: 'lantern_6', lamp_lampshade: 'cylinder', lamp_ball: 'moon', lamp_ornament: 'medallion', lamp_heart: 'heart',
    }
    for (const [id, existing] of Object.entries(nearest)) {
      assert.equal(DEFAULT_LITHOPHANE_TEMPLATE_BASE_PRICES[id], DEFAULT_LITHOPHANE_TEMPLATE_BASE_PRICES[existing], id)
    }
  })

  it('public options list them and expose editable base prices', () => {
    const pub = buildPublicOptions(null)
    for (const shape of LAMP_SHAPES) {
      const t = pub.templates.find((x) => x.id === `lamp_${shape}`)
      assert.ok(t)
      assert.ok(Number.isInteger(t.basePriceCents) && t.basePriceCents > 0)
    }
  })

  it('an admin price override applies to a lamp template through the same pricing config', () => {
    const cfg = { templates: { lamp_heart: { basePriceCents: 12345 } }, pricePerCm3Cents: 0, addOns: { ledPuckWarmWhiteCents: 0 } }
    assert.equal(priceForLithophane('lamp_heart', 50, { lighting: { puckType: 'warm_white' } }, cfg), 12345)
  })
})

describe('lamp creator design validation', () => {
  it('accepts a design with no uploaded photo, for every shape', () => {
    for (const shape of LAMP_SHAPES) {
      const out = validateLithophaneDesignInput(lampInput(shape), { userId: USER })
      assert.equal(out.templateId, `lamp_${shape}`)
      assert.deepEqual(out.photoKeys, [], 'no original photo is stored')
      assert.equal(out.designConfig.modelledPhotoCount, 1)
      assert.equal(out.designConfig.uploadedPhotoCount, 0)
      assert.equal(out.designConfig.lamp.shapeId, shape)
      assert.equal(out.designConfig.lamp.imageDigest, DIGEST)
      assert.equal(out.designConfig.lamp.image.exposureStops, 0.5)
      assert.equal(out.designConfig.lamp.image.rotationDeg, 90)
    }
  })

  it('keeps the real dimensions and thickness range instead of clamping them', () => {
    const out = validateLithophaneDesignInput(
      lampInput('cylinder', { lamp: { params: { diameterMm: 220, heightMm: 260, minThicknessMm: 0.4, maxThicknessMm: 6 } } }),
      { userId: USER }
    )
    assert.equal(out.designConfig.dimensions.diameterMm, 220)
    assert.equal(out.designConfig.dimensions.heightMm, 260)
    assert.equal(out.designConfig.dimensions.minThicknessMm, 0.4)
    assert.equal(out.designConfig.dimensions.maxThicknessMm, 6)
  })

  it('still requires an uploaded photo for the existing Photo Lamp templates', () => {
    assert.throws(() => validateLithophaneDesignInput({ templateId: 'cylinder', title: 'x', designConfig: {} }, { userId: USER }), rejects400(/uploaded photo is required/))
  })

  it('requires the lamp block and a matching shape', () => {
    assert.throws(() => validateLithophaneDesignInput({ title: 'x', templateId: 'lamp_flat', designConfig: {} }, { userId: USER }), rejects400(/"lamp" block/))
    assert.throws(() => validateLithophaneDesignInput(lampInput('cylinder', { lamp: { shapeId: 'box' } }), { userId: USER }), rejects400(/shapeId must be "cylinder"/))
  })

  it('rejects a missing or malformed image digest', () => {
    for (const bad of [undefined, '', 'abc', 'g'.repeat(64), 'a'.repeat(63)]) {
      assert.throws(() => validateLithophaneDesignInput(lampInput('flat', { lamp: { imageDigest: bad } }), { userId: USER }), rejects400(/imageDigest/))
    }
  })

  it('rejects out-of-range tone settings and parameters', () => {
    const cases = [
      [{ image: { exposureStops: 4 } }, /exposureStops/],
      [{ image: { gamma: 0.1 } }, /gamma/],
      [{ image: { brightness: 'high' } }, /brightness/],
      [{ image: { invert: 'yes' } }, /invert/],
      [{ image: { cropAspect: '5:7' } }, /cropAspect/],
      [{ params: { widthMm: 5, heightMm: 100 } }, /widthMm/],
      [{ params: { heightMm: 100, minThicknessMm: 1.9, maxThicknessMm: 2 } }, /maxThicknessMm/],
      [{ params: { heightMm: Infinity } }, /heightMm/],
      [{ params: { 'bad key': 1 } }, /invalid name/],
      [{ params: { choice: 'drop table;' } }, /short choice name/],
      [{ params: { nested: { a: 1 } } }, /number, true\/false/],
    ]
    for (const [lamp, re] of cases) {
      assert.throws(() => validateLithophaneDesignInput(lampInput('flat', { lamp }), { userId: USER }), rejects400(re), JSON.stringify(lamp))
    }
    const tooMany = Object.fromEntries(Array.from({ length: 41 }, (_, i) => [`p${i}`, i]))
    assert.throws(() => validateLithophaneDesignInput(lampInput('flat', { lamp: { params: tooMany } }), { userId: USER }), rejects400(/at most 40/))
  })

  it('allows at most one photo reference and still validates an owned one', () => {
    const photo = (slot) => ({ slotIndex: slot, photoKey: `photo-lamp-photos/${USER}/p${slot}.jpg`, width: 800, height: 900 })
    const ok = validateLithophaneDesignInput(lampInput('flat', { photoKeys: [photo(0)] }), { userId: USER })
    assert.equal(ok.photoKeys.length, 1)
    assert.throws(() => validateLithophaneDesignInput(lampInput('flat', { photoKeys: [photo(0), photo(1)] }), { userId: USER }), rejects400(/at most 1 photo/))
    assert.throws(
      () => validateLithophaneDesignInput(lampInput('flat', { photoKeys: [{ slotIndex: 0, photoKey: 'photo-lamp-photos/other_user/p.jpg' }] }), { userId: USER }),
      rejects400(/does not belong to your account/)
    )
  })

  it('design identity: same design same hash; photo, settings or tone change the hash', () => {
    const base = validateLithophaneDesignInput(lampInput('arc'), { userId: USER }).paramsHash
    assert.equal(validateLithophaneDesignInput(lampInput('arc'), { userId: USER }).paramsHash, base)
    const different = [
      lampInput('arc', { lamp: { imageDigest: 'b'.repeat(64) } }),
      lampInput('arc', { lamp: { params: { widthMm: 101, heightMm: 120, minThicknessMm: 0.8, maxThicknessMm: 3.2, baseEnabled: true, opening: 'bottom' } } }),
      lampInput('arc', { lamp: { image: { brightness: 5, contrast: 10, exposureStops: 1, gamma: 1, zoom: 1.2, rotationDeg: 90, cropAspect: '3:4' } } }),
      lampInput('flat'),
    ]
    const hashes = new Set([base])
    for (const d of different) hashes.add(validateLithophaneDesignInput(d, { userId: USER }).paramsHash)
    assert.equal(hashes.size, 5)
  })

  it('does not accept a lamp block on an existing Photo Lamp template as extra identity noise', () => {
    const photo = { slotIndex: 0, photoKey: `photo-lamp-photos/${USER}/p0.jpg`, width: 800, height: 900 }
    const out = validateLithophaneDesignInput(
      { templateId: 'cylinder', title: 'x', photoKeys: [photo], designConfig: { lamp: { shapeId: 'cylinder' } } },
      { userId: USER }
    )
    assert.equal(out.designConfig.lamp, undefined)
  })
})

describe('lamp creator order flow (mocked database and storage)', () => {
  it('creates a design with no photo in storage, prices it from the measured volume and keeps the mesh policy', async () => {
    const deps = makeDeps()
    const { design, created } = await createLithophaneDesign(USER, lampInput('cylinder'), deps)
    assert.equal(created, true)
    assert.equal(design.status, 'PENDING')
    assert.deepEqual(design.photoKeys, [])
    assert.equal(deps.files.size, 0, 'nothing is uploaded or stored at design creation')

    const stl = gridBoxStl({ n: 4, x: 60, y: 40, z: 10 })
    const ready = await storeStl(USER, design.id, stl, undefined, deps)
    assert.equal(ready.status, 'READY')
    assert.ok(ready.solidVolumeCm3 >= 1)
    // Price parity: the stored unit price is exactly the shared price function (also used by the cart and checkout).
    assert.equal(ready.unitPriceCents, priceForLithophane('lamp_cylinder', ready.solidVolumeCm3, ready.designConfig, null))
    // Single modelled photo: never an extra-photo fee.
    assert.equal(ready.designConfig.modelledPhotoCount, 1)

    const pub = toPublicLithophaneDesign(ready)
    assert.equal(pub.templateId, 'lamp_cylinder')
    assert.equal(pub.designConfig.lamp.shapeId, 'cylinder')
    assert.equal(pub.designConfig.serverMeshCheck, undefined, 'server internals stay private')
  })

  it('re-ordering the identical design returns the same record (no duplicate)', async () => {
    const deps = makeDeps()
    const first = await createLithophaneDesign(USER, lampInput('box'), deps)
    await storeStl(USER, first.design.id, gridBoxStl(), undefined, deps)
    const second = await createLithophaneDesign(USER, lampInput('box'), deps)
    assert.equal(second.created, false)
    assert.equal(second.design.id, first.design.id)
    assert.equal(deps.rows.size, 1)
    // A byte-different regenerated STL for the same READY design must not fail the re-order.
    const again = await storeStl(USER, first.design.id, gridBoxStl({ n: 5 }), undefined, deps)
    assert.equal(again.id, first.design.id)
    // A different photo (digest) is a different design.
    const other = await createLithophaneDesign(USER, lampInput('box', { lamp: { imageDigest: 'c'.repeat(64) } }), deps)
    assert.equal(other.created, true)
    assert.notEqual(other.design.id, first.design.id)
  })

  it('one customer cannot create or read a design under another customer', async () => {
    const deps = makeDeps()
    const a = await createLithophaneDesign('user_a', lampInput('heart'), deps)
    const b = await createLithophaneDesign('user_b', lampInput('heart'), deps)
    assert.notEqual(a.design.id, b.design.id)
    await assert.rejects(() => storeStl('user_b', a.design.id, gridBoxStl(), undefined, deps), (e) => e instanceof HttpError && e.status === 404)
  })

  it('server mesh validation is still authoritative: a client claim of VALID cannot admit an open mesh', async () => {
    const deps = makeDeps()
    const claimValid = { status: 'VALID', openEdgeCount: 0, nonManifoldEdgeCount: 0, degenerateTriangleCount: 0, triangleCount: 96, requiresManualReview: false }
    const { design } = await createLithophaneDesign(USER, lampInput('ball', { meshValidation: claimValid }), deps)
    const openMesh = gridBoxStl({ n: 4, drop: 64 }) // two whole faces missing
    assert.equal(analyzeBinaryStlTopology(openMesh).status, 'INVALID', 'precondition: the server measures this mesh as INVALID')
    await assert.rejects(() => storeStl(USER, design.id, openMesh, undefined, deps), (e) => e instanceof HttpError && e.status === 400)
    assert.equal(deps.rows.get(design.id).status, 'PENDING')
    assert.equal(deps.files.size, 0, 'a rejected file is never stored')
  })

  it('a client that reports INVALID cannot create the design (blocked by default)', async () => {
    const deps = makeDeps()
    const claimInvalid = { status: 'INVALID', openEdgeCount: 10, nonManifoldEdgeCount: 0, degenerateTriangleCount: 0, triangleCount: 96, requiresManualReview: true }
    await assert.rejects(() => createLithophaneDesign(USER, lampInput('ball', { meshValidation: claimInvalid }), deps), (e) => e instanceof HttpError && e.status === 400)
    assert.equal(deps.rows.size, 0)
  })

  it('a repairable mesh (NEEDS_REVIEW) is accepted but the server flags the design for manual engineering review', async () => {
    const deps = makeDeps()
    const { design } = await createLithophaneDesign(USER, lampInput('polygon'), deps)
    const repairable = gridBoxStl({ n: 4, drop: 1 })
    assert.equal(analyzeBinaryStlTopology(repairable).status, 'NEEDS_REVIEW')
    const ready = await storeStl(USER, design.id, repairable, undefined, deps)
    assert.equal(ready.status, 'READY')
    assert.equal(ready.designConfig.requiresManualReview, true)
    assert.equal(ready.designConfig.meshStatus, 'NEEDS_REVIEW')
    const admin = toPublicLithophaneDesign(ready, { admin: true })
    assert.equal(admin.requiresManualReview, true)
    assert.equal(admin.meshStatus, 'NEEDS_REVIEW')
  })

  it('base and lid/frame parts upload through the existing base and cap routes and are mesh-checked', async () => {
    const deps = makeDeps()
    const { design } = await createLithophaneDesign(USER, lampInput('frame'), deps)
    await storeStl(USER, design.id, gridBoxStl(), undefined, deps)
    const withBase = await storeBaseStl(USER, design.id, gridBoxStl({ n: 3, x: 50, y: 50, z: 18 }), undefined, deps)
    assert.ok(withBase.baseStlKey)
    const withCap = await storeCapStl(USER, design.id, gridBoxStl({ n: 3, x: 50, y: 50, z: 8 }), undefined, deps)
    assert.ok(withCap.designConfig.capStl.sha256)
    const pub = toPublicLithophaneDesign(withCap, { admin: true })
    assert.equal(pub.hasStl, true)
    assert.equal(pub.hasBaseStl, true)
    assert.equal(pub.hasCapStl, true)
    assert.ok(pub.manufacturingPackage.notVerified.includes('led-cavity'))
    assert.equal(pub.manufacturingPackage.photoFiles, 0)
    // The cap upload is also server-checked: an open file is refused.
    await assert.rejects(() => storeCapStl(USER, design.id, gridBoxStl({ n: 4, drop: 64 }), undefined, deps), (e) => e instanceof HttpError && e.status === 400)
  })
})

describe('test hygiene', () => {
  it('the run wrote nothing into the repository storage folder', () => {
    assert.ok(existsSync(STORAGE_DIR))
    const repoStorage = path.resolve(process.cwd(), 'storage', 'test-previews')
    assert.equal(existsSync(repoStorage), false)
    assert.ok(Array.isArray(readdirSync(STORAGE_DIR)))
  })
})
