import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Safety: never let these tests reach a real database or the repo's storage.
process.env.DATABASE_URL = 'mysql://test:test@127.0.0.1:1/none'
process.env.STORAGE_LOCAL_DIR = mkdtempSync(path.join(os.tmpdir(), 'photolamp-authority-'))
delete process.env.PHOTO_LAMP_ALLOW_INVALID_MESH

const here = path.dirname(fileURLToPath(import.meta.url))
const { HttpError } = await import('../src/utils/httpError.js')
const service = await import('../src/modules/lithophaneDesigner/lithophaneDesignService.js')
const topology = await import('../src/modules/lithophaneDesigner/meshTopology.js')
const policy = await import('../src/modules/lithophaneDesigner/meshValidationPolicy.js')
const { validateBinaryStl } = await import('../src/modules/customizer/stlValidator.js')
const F = await import('./support/meshFixtures.js')

const { createLithophaneDesign, storeStl, storeBaseStl, storeCapStl, toPublicLithophaneDesign } = service
const { analyzeBinaryStlTopology } = topology

const USER = 'user_1'
const rejects400 = (re) => (err) => err instanceof HttpError && err.status === 400 && re.test(err.message)

function makeDeps() {
  const rows = new Map()
  let n = 0
  const files = new Map([[`photo-lamp-photos/${USER}/p0.jpg`, Buffer.from('x')]])
  const byHash = (userId, hash) => [...rows.values()].find((r) => r.userId === userId && r.paramsHash === hash) ?? null
  return {
    rows,
    files,
    prisma: {
      lithophaneDesign: {
        findUnique: async ({ where }) =>
          where.id ? rows.get(where.id) ?? null : where.userId_paramsHash ? byHash(where.userId_paramsHash.userId, where.userId_paramsHash.paramsHash) : null,
        create: async ({ data }) => {
          const row = { id: `design_${++n}`, status: 'PENDING', stlKey: null, stlSha256: null, baseStlKey: null, previewKey: null, solidVolumeCm3: null, createdAt: new Date(), ...data }
          rows.set(row.id, row)
          return row
        },
        update: async ({ where, data }) => Object.assign(rows.get(where.id), data),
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

const claim = (status, extra = {}) => ({
  status, openEdgeCount: 0, nonManifoldEdgeCount: 0, degenerateTriangleCount: 0, triangleCount: 1200, issues: [], ...extra,
})

function input(meshValidation, extra = {}) {
  return {
    templateId: 'cylinder',
    title: 'Test lamp',
    photoKeys: [{ slotIndex: 0, photoKey: `photo-lamp-photos/${USER}/p0.jpg`, width: 1200, height: 1600 }],
    designConfig: { dimensions: { heightMm: 120, diameterMm: 90, minThicknessMm: 0.8, maxThicknessMm: 3.2 } },
    meshValidation,
    ...extra,
  }
}

// The customer's browser claims VALID and does NOT set requiresManualReview.
async function liar() {
  const deps = makeDeps()
  const { design } = await createLithophaneDesign(USER, input(claim('VALID')), deps)
  return { deps, design }
}

describe('server constants match the browser validator', () => {
  const clientFile = path.resolve(here, '../../customer-frontend/src/features/photoLampStudio/geometry/meshValidator.ts')
  const names = [
    'REVIEW_MAX_OPEN_LENGTH_RATIO', 'REVIEW_MAX_NON_MANIFOLD_EDGES', 'REVIEW_MAX_WINDING_EDGES', 'WARNING_MAX_DEGENERATE_RATIO',
    'MIN_PLAUSIBLE_SIZE_MM', 'MAX_PLAUSIBLE_SIZE_MM', 'WELD_CELL_MM', 'DEGENERATE_AREA_MM2',
  ]
  it('every shared threshold is identical (fails if either side drifts)', () => {
    const text = readFileSync(clientFile, 'utf8')
    for (const name of names) {
      const match = text.match(new RegExp(`(?:export )?const ${name} = ([0-9._eE+-]+);`))
      assert.ok(match, `${name} not found in the browser validator`)
      assert.equal(topology[name], Number(match[1].replace(/_/g, '')), `${name} differs between server and browser`)
    }
    const edgeBase = text.match(/const EDGE_BASE = (\d+);/)
    assert.equal(Number(edgeBase[1]), 2 ** 26)
  })
})

describe('server analyzer detections', () => {
  const s = (buf) => analyzeBinaryStlTopology(buf)
  it('closed mesh VALID; inside-out (negative volume) INVALID', () => {
    assert.equal(s(F.gridBoxStl({ n: 4 })).status, 'VALID')
    const inside = s(F.insideOutBoxStl({ n: 4 }))
    assert.equal(inside.status, 'INVALID')
    assert.ok(inside.signedVolumeMm3 < 0)
    assert.ok(inside.issues.some((i) => i.code === 'inside_out'))
  })
  it('open edges: small gap NEEDS_REVIEW, large hole INVALID', () => {
    const small = s(F.holedBoxStl({ n: 20, drop: 1 }))
    assert.equal(small.status, 'NEEDS_REVIEW')
    assert.equal(small.openEdgeCount, 3)
    assert.equal(s(F.holedBoxStl({ n: 2, drop: 24 })).status, 'INVALID')
  })
  it('non-manifold edges: few NEEDS_REVIEW, many INVALID', () => {
    const few = s(F.nonManifoldBoxStl({ n: 20, fins: 3 }))
    assert.equal(few.status, 'NEEDS_REVIEW')
    assert.ok(few.nonManifoldEdgeCount >= 1)
    const many = s(F.nonManifoldBoxStl({ n: 40, fins: 40 }))
    assert.equal(many.status, 'INVALID')
    assert.ok(many.nonManifoldEdgeCount > topology.REVIEW_MAX_NON_MANIFOLD_EDGES)
  })
  it('degenerate triangles: light WARNING, heavy NEEDS_REVIEW', () => {
    assert.equal(s(F.degenerateBoxStl({ n: 20, share: 0.005 })).status, 'WARNING')
    assert.equal(s(F.degenerateBoxStl({ n: 20, share: 0.05 })).status, 'NEEDS_REVIEW')
  })
  it('winding conflicts are detected', () => {
    const tris = F.parseTris(F.gridBoxStl({ n: 4 }))
    // flip a single triangle: its three edges now conflict with their neighbours
    tris[5] = [tris[5][0], tris[5][2], tris[5][1]]
    const buf = Buffer.alloc(84 + tris.length * 50)
    buf.writeUInt32LE(tris.length, 80)
    tris.forEach((t, i) => t.forEach((v, k) => v.forEach((val, a) => buf.writeFloatLE(val, 84 + i * 50 + 12 + k * 12 + a * 4))))
    const r = s(buf)
    assert.ok(r.inconsistentWindingEdgeCount > 0)
    assert.notEqual(r.status, 'VALID')
  })
  it('wrong scale (tiny part) is INVALID', () => {
    assert.equal(s(F.gridBoxStl({ n: 2, x: 2, y: 2, z: 2 })).status, 'INVALID')
  })
  it('fails closed, never skips: garbage, truncated, empty, NaN, over-limit, timeout, legacy SKIPPED', () => {
    for (const buf of [Buffer.from('nope'), Buffer.alloc(10), null, 'text']) {
      const r = s(buf)
      assert.equal(r.status, 'INVALID')
      assert.notEqual(r.status, 'SKIPPED')
    }
    const truncated = F.gridBoxStl({ n: 2 }).subarray(0, 500)
    assert.equal(s(truncated).status, 'INVALID')
    const empty = Buffer.alloc(84)
    assert.equal(s(empty).status, 'INVALID')
    const nan = F.gridBoxStl({ n: 2 })
    nan.writeFloatLE(NaN, 84 + 12)
    assert.equal(s(nan).status, 'INVALID')
    assert.equal(s(F.gridBoxStl({ n: 4 }), { maxTriangles: 10 }).triangleCount, 192) // sanity: options object ignored here
    assert.equal(analyzeBinaryStlTopology(F.gridBoxStl({ n: 4 }), { maxTriangles: 10 }).status, 'INVALID')
    assert.equal(analyzeBinaryStlTopology(F.gridBoxStl({ n: 4 }), { deadlineMs: -1 }).issues[0].code, 'analysis_timeout')
    assert.equal(policy.classifyServerTopology({ status: 'SKIPPED' }), 'INVALID')
    assert.equal(policy.classifyServerTopology(null), 'INVALID')
    assert.equal(policy.classifyServerTopology(undefined), 'INVALID')
  })
  it('a missing server measurement can never pass (policy fails closed)', () => {
    assert.throws(() => policy.applyServerMeshCheck({}, 'panel', null), rejects400(/open or broken surfaces/))
  })
})

describe('adversarial: the client claims VALID (and no manual review) for a defective mesh', () => {
  it('small open-edge gap: accepted only as NEEDS_REVIEW, server sets the review flag, discrepancy stored', async () => {
    const { deps, design } = await liar()
    const ready = await storeStl(USER, design.id, F.holedBoxStl({ n: 40, drop: 1 }), undefined, deps)
    const c = ready.designConfig
    assert.equal(c.clientStatus, 'VALID')
    assert.equal(c.serverStatus, 'NEEDS_REVIEW')
    assert.equal(c.meshStatus, 'NEEDS_REVIEW')
    assert.equal(c.requiresManualReview, true)
    assert.equal(c.reviewFlaggedBy, 'server')
    assert.deepEqual(c.meshDiscrepancies, [{ part: 'panel', clientStatus: 'VALID', serverStatus: 'NEEDS_REVIEW' }])
    const admin = toPublicLithophaneDesign(ready, { admin: true })
    assert.equal(admin.serverStatus, 'NEEDS_REVIEW')
    assert.equal(admin.clientStatus, 'VALID')
    assert.equal(admin.manufacturingPackage.partStatuses.panel, 'NEEDS_REVIEW')
    assert.equal(toPublicLithophaneDesign(ready).designConfig.serverStatus, undefined) // internal fields hidden from customers
  })

  it('large hole: rejected, nothing stored, design not READY', async () => {
    const { deps, design } = await liar()
    await assert.rejects(() => storeStl(USER, design.id, F.holedBoxStl({ n: 2, drop: 24 }), undefined, deps), rejects400(/open or broken surfaces/))
    assert.equal(deps.rows.get(design.id).status, 'PENDING')
    assert.equal(deps.files.size, 1)
  })

  it('non-manifold: a few edges accepted for review, many rejected', async () => {
    const a = await liar()
    const ready = await storeStl(USER, a.design.id, F.nonManifoldBoxStl({ n: 20, fins: 3 }), undefined, a.deps)
    assert.equal(ready.designConfig.meshStatus, 'NEEDS_REVIEW')
    assert.equal(ready.designConfig.requiresManualReview, true)
    const b = await liar()
    await assert.rejects(() => storeStl(USER, b.design.id, F.nonManifoldBoxStl({ n: 40, fins: 40 }), undefined, b.deps), rejects400(/open or broken surfaces/))
  })

  it('inside-out (negative volume): rejected even though its absolute volume is plausible', async () => {
    const { deps, design } = await liar()
    const stl = F.insideOutBoxStl({ n: 4 })
    validateBinaryStl(stl) // the generic upload validator alone would accept it
    await assert.rejects(() => storeStl(USER, design.id, stl, undefined, deps), rejects400(/open or broken surfaces/))
    assert.equal(deps.rows.get(design.id).status, 'PENDING')
  })

  it('degenerate-heavy: NEEDS_REVIEW; degenerate-light: WARNING, no review flag', async () => {
    const heavy = await liar()
    const h = await storeStl(USER, heavy.design.id, F.degenerateBoxStl({ n: 20, share: 0.05 }), undefined, heavy.deps)
    assert.equal(h.designConfig.meshStatus, 'NEEDS_REVIEW')
    assert.equal(h.designConfig.requiresManualReview, true)
    const light = await liar()
    const l = await storeStl(USER, light.design.id, F.degenerateBoxStl({ n: 20, share: 0.005 }), undefined, light.deps)
    assert.equal(l.designConfig.meshStatus, 'WARNING')
    assert.equal(l.designConfig.requiresManualReview, false)
    assert.equal(l.designConfig.serverStatus, 'WARNING')
  })

  it('garbage, truncated and ASCII STL are rejected', async () => {
    const { deps, design } = await liar()
    const truncated = Buffer.from(F.gridBoxStl({ n: 4 }).subarray(0, 1000))
    for (const bad of [Buffer.from('garbage bytes'), truncated, Buffer.from('solid x\nendsolid x\n'), Buffer.alloc(0)]) {
      await assert.rejects(() => storeStl(USER, design.id, bad, undefined, deps), (e) => e instanceof HttpError && e.status === 400)
    }
    assert.equal(deps.rows.get(design.id).status, 'PENDING')
  })

  it('near 1,000,000 triangles: measured (not skipped), accepted when closed; time is bounded', async () => {
    const { deps, design } = await liar()
    const slab = F.slabStl({ n: 496 })
    assert.ok(slab.readUInt32LE(80) > 980_000 && slab.readUInt32LE(80) <= 1_000_000)
    const t0 = Date.now()
    const ready = await storeStl(USER, design.id, slab, undefined, deps)
    const ms = Date.now() - t0
    console.log(`# near-1M mesh: ${slab.readUInt32LE(80)} triangles, ${(slab.length / 1048576).toFixed(1)} MB, upload+measure ${ms} ms`)
    assert.equal(ready.designConfig.serverMeshCheck.panel.triangleCount, slab.readUInt32LE(80))
    assert.equal(ready.designConfig.serverStatus, 'VALID')
    assert.ok(ms < 15_000, `took ${ms} ms`)
  })

  it('over 1,000,000 triangles: rejected with the clear limit error', async () => {
    const { deps, design } = await liar()
    const over = F.slabStl({ n: 500 })
    assert.ok(over.readUInt32LE(80) > 1_000_000)
    await assert.rejects(() => storeStl(USER, design.id, over, undefined, deps), rejects400(/unsupported number of triangles/))
    assert.equal(analyzeBinaryStlTopology(over).status, 'INVALID') // and the analyzer itself would not skip it either
  })
})

describe('authority: effective status is the worst of server and client; client can only escalate', () => {
  it('client claiming INVALID for a perfectly valid mesh is blocked by default', async () => {
    const deps = makeDeps()
    await assert.rejects(() => createLithophaneDesign(USER, input(claim('INVALID')), deps), rejects400(/cannot be ordered/))
    assert.equal(deps.rows.size, 0)
  })

  it('with the policy switch ON the escalated INVALID stays INVALID and flagged for review, never VALID', async () => {
    process.env.PHOTO_LAMP_ALLOW_INVALID_MESH = 'true'
    try {
      const deps = makeDeps()
      const { design } = await createLithophaneDesign(USER, input(claim('INVALID')), deps)
      assert.equal(design.designConfig.meshStatus, 'INVALID')
      assert.equal(design.designConfig.requiresManualReview, true)
      const ready = await storeStl(USER, design.id, F.gridBoxStl({ n: 5 }), undefined, deps)
      assert.equal(ready.designConfig.serverStatus, 'VALID')
      assert.equal(ready.designConfig.clientStatus, 'INVALID')
      assert.equal(ready.designConfig.meshStatus, 'INVALID') // the client's escalation is kept
      assert.equal(ready.designConfig.requiresManualReview, true)
      // and a severely invalid mesh is stored only flagged, as INVALID
      const lie = await liar()
      const severe = await storeStl(USER, lie.design.id, F.holedBoxStl({ n: 2, drop: 24 }), undefined, lie.deps)
      assert.equal(severe.designConfig.meshStatus, 'INVALID')
      assert.equal(severe.designConfig.requiresManualReview, true)
    } finally {
      delete process.env.PHOTO_LAMP_ALLOW_INVALID_MESH
    }
  })

  it('INVALID stays blocked by default after the switch is turned back off', async () => {
    const { deps, design } = await liar()
    await assert.rejects(() => storeStl(USER, design.id, F.holedBoxStl({ n: 2, drop: 24 }), undefined, deps), rejects400(/open or broken surfaces/))
  })

  it('a refreshed client report can never clear a review flag the server already set', async () => {
    const { deps, design } = await liar()
    await storeBaseStl(USER, design.id, F.holedBoxStl({ n: 20, drop: 1 }), undefined, deps) // server finds a defect in the base
    assert.equal(deps.rows.get(design.id).designConfig.requiresManualReview, true)
    const again = await createLithophaneDesign(USER, input(claim('VALID')), deps) // same design re-submitted, client claims VALID
    assert.equal(again.created, false)
    assert.equal(again.design.designConfig.requiresManualReview, true)
    assert.equal(again.design.designConfig.meshStatus, 'NEEDS_REVIEW')
  })
})

describe('validation runs for every manufacturing upload path', () => {
  it('base: small defect flagged per part, severe rejected', async () => {
    const { deps, design } = await liar()
    const ok = await storeBaseStl(USER, design.id, F.holedBoxStl({ n: 20, drop: 1 }), undefined, deps)
    assert.equal(ok.designConfig.serverMeshCheck.base.classification, 'NEEDS_REVIEW')
    assert.equal(toPublicLithophaneDesign(ok, { admin: true }).manufacturingPackage.partStatuses.base, 'NEEDS_REVIEW')
    await assert.rejects(() => storeBaseStl(USER, design.id, F.holedBoxStl({ n: 2, drop: 24 }), undefined, deps), rejects400(/open or broken surfaces/))
    await assert.rejects(() => storeBaseStl(USER, design.id, F.insideOutBoxStl({ n: 4 }), undefined, deps), rejects400(/open or broken surfaces/))
  })

  it('cap: small defect flagged, severe rejected, and a re-upload is still checked', async () => {
    const { deps, design } = await liar()
    await assert.rejects(() => storeCapStl(USER, design.id, F.insideOutBoxStl({ n: 4 }), undefined, deps), rejects400(/open or broken surfaces/))
    const ok = await storeCapStl(USER, design.id, F.holedBoxStl({ n: 20, drop: 1 }), undefined, deps)
    assert.equal(ok.designConfig.serverMeshCheck.cap.classification, 'NEEDS_REVIEW')
    // first upload wins, but a severely invalid second file must not slip through the shortcut
    await assert.rejects(() => storeCapStl(USER, design.id, F.holedBoxStl({ n: 2, drop: 24 }), undefined, deps), rejects400(/open or broken surfaces/))
  })

  it('panel re-order of an already READY design still checks the regenerated file', async () => {
    const { deps, design } = await liar()
    const ready = await storeStl(USER, design.id, F.gridBoxStl({ n: 4 }), undefined, deps)
    assert.equal(ready.status, 'READY')
    await assert.rejects(() => storeStl(USER, design.id, F.holedBoxStl({ n: 2, drop: 24 }), undefined, deps), rejects400(/open or broken surfaces/))
    const kept = await storeStl(USER, design.id, F.gridBoxStl({ n: 4, x: 60.001 }), undefined, deps) // valid regenerated file still succeeds
    assert.equal(kept.stlSha256, ready.stlSha256)
  })
})

describe('nine archetypes: the server measures the same status as the browser (panel, base, cap)', () => {
  const dir = path.join(os.tmpdir(), 'photolamp-fixtures')
  const manifestPath = path.join(dir, 'manifest.json')
  const frontend = path.resolve(here, '../../customer-frontend')
  const script = path.resolve(here, 'support/generatePhotoLampFixtures.ts')
  const expectedPanel = {
    cylinder: 'NEEDS_REVIEW', rectangle: 'VALID', four_sided: 'INVALID', heart: 'INVALID', curved: 'VALID',
    moon: 'INVALID', hexagonal: 'INVALID', circular: 'VALID', rotating: 'NEEDS_REVIEW',
  }

  if (!existsSync(manifestPath)) {
    spawnSync('npx', ['--no-install', 'tsx', script, dir], { cwd: frontend, shell: true, stdio: 'ignore', timeout: 240_000 })
  }

  if (!existsSync(manifestPath)) {
    it('fixtures missing', { skip: true }, () => {})
    console.log(`# SKIPPED nine-archetype test: fixtures not found. Generate them with:\n#   cd apps/customer-frontend && npx --no-install tsx ../backend/test/support/generatePhotoLampFixtures.ts "${dir}"`)
  } else {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    for (const shape of Object.keys(expectedPanel)) {
      for (const part of ['panel', 'base', 'cap']) {
        it(`${shape} ${part}: server status equals the browser status`, () => {
          const client = manifest[shape][part]
          const server = analyzeBinaryStlTopology(readFileSync(path.join(dir, `${shape}_${part}.stl`)))
          assert.equal(server.status, client.clientStatus, `${shape} ${part}: server ${server.status} (${server.issues.map((i) => i.code)}) vs browser ${client.clientStatus}`)
          assert.equal(server.triangleCount, client.triangleCount)
          if (part === 'panel') assert.equal(server.status, expectedPanel[shape])
        })
      }
    }

    it('end to end: server decision per lamp when the client claims VALID', async () => {
      for (const [shape, status] of Object.entries(expectedPanel)) {
        const { deps, design } = await liar()
        const stl = readFileSync(path.join(dir, `${shape}_panel.stl`))
        if (status === 'INVALID') {
          await assert.rejects(() => storeStl(USER, design.id, stl, undefined, deps), rejects400(/open or broken surfaces/), shape)
        } else {
          const ready = await storeStl(USER, design.id, stl, undefined, deps)
          assert.equal(ready.designConfig.meshStatus, status, shape)
          assert.equal(ready.designConfig.requiresManualReview, status === 'NEEDS_REVIEW', shape)
        }
      }
    })
  }
})
