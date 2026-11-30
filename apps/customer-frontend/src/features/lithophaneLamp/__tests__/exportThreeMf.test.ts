import test from 'node:test'
import assert from 'node:assert/strict'
import { buildThreeMf, planLayout } from '../engine/export/threeMf'
import { ExportError } from '../engine/export/validate'
import type { LampPart, LampResult } from '../types'
import { analyzeMesh } from '../../photoLampStudio/geometry/meshValidator'
import {
  applyTransform,
  boundsOf,
  child,
  findAll,
  makeBox,
  makeCylinder,
  parseXml,
  readZip,
  signedVolumeIndexed,
  toGeometry,
  type XmlNode,
  type ZipFile,
} from './exportTestUtils'

const CORE_NS = 'http://schemas.microsoft.com/3dmanufacturing/core/2015/02'
const REL_MODEL = 'http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel'
const text = (f: ZipFile): string => new TextDecoder().decode(f.data)
const byPath = (files: ZipFile[], path: string): ZipFile => {
  const f = files.find((x) => x.path === path)
  assert.ok(f, `package is missing ${path}`)
  return f
}

function lamp(parts: LampPart[]): LampResult {
  return {
    shapeId: 'cylinder',
    parts,
    dimensionsMm: { widthMm: 1, depthMm: 1, heightMm: 1 },
    triangleCount: parts.reduce((s, p) => s + p.indices.length / 3, 0),
    warnings: [],
  }
}

const sample = (): LampPart[] => [
  makeBox(60, 4, 80, 'lithophane', '#E8E0D0'),
  makeCylinder(25, 12, 48, 'base', '#303030'),
  makeCylinder(20, 6, 32, 'lid', '#a1b2c3'),
]

const FIXED = { creationDate: '2026-11-28' }

function parseModel(files: ZipFile[]): XmlNode {
  return parseXml(text(byPath(files, '3D/3dmodel.model')))
}

test('3MF plain: package structure, content types and relationships', async () => {
  const files = readZip(await buildThreeMf(lamp(sample()), { title: 'My <Lamp> & "Co"', ...FIXED }))
  assert.equal(files[0].path, '[Content_Types].xml', 'content types must be the first entry')
  assert.deepEqual(files.map((f) => f.path).sort(), ['3D/3dmodel.model', '[Content_Types].xml', '_rels/.rels'].sort())

  const types = parseXml(text(byPath(files, '[Content_Types].xml')))
  assert.equal(types.name, 'Types')
  const defaults = findAll(types, 'Default')
  assert.ok(defaults.some((d) => d.attrs.Extension === 'rels' && d.attrs.ContentType.includes('relationships')))
  assert.ok(defaults.some((d) => d.attrs.Extension === 'model' && d.attrs.ContentType === 'application/vnd.ms-package.3dmanufacturing-3dmodel+xml'))

  const rels = findAll(parseXml(text(byPath(files, '_rels/.rels'))), 'Relationship')
  assert.equal(rels.length, 1)
  assert.equal(rels[0].attrs.Target, '/3D/3dmodel.model')
  assert.equal(rels[0].attrs.Type, REL_MODEL)
  assert.ok(rels[0].attrs.Id)
})

test('3MF plain: model header, units, metadata and escaping', async () => {
  const files = readZip(await buildThreeMf(lamp(sample()), { title: 'My <Lamp> & "Co"', designer: "O'Neil", ...FIXED }))
  const model = parseModel(files)
  assert.equal(model.name, 'model')
  assert.equal(model.attrs.unit, 'millimeter')
  assert.equal(model.attrs.xmlns, CORE_NS)
  const meta = Object.fromEntries(findAll(model, 'metadata').map((m) => [m.attrs.name, m.text]))
  assert.equal(meta.Title, 'My &lt;Lamp&gt; &amp; &quot;Co&quot;', 'title is stored XML-escaped')
  assert.equal(meta.Designer, 'O&apos;Neil')
  assert.equal(meta.CreationDate, '2026-11-28')
  assert.match(meta.Application, /Giftora/)
})

test('3MF plain: one object per part, unique ids and names, meshes identical to the input', async () => {
  const parts = sample()
  const files = readZip(await buildThreeMf(lamp(parts), FIXED))
  const model = parseModel(files)
  const resources = child(model, 'resources')!
  const objects = resources.children.filter((c) => c.name === 'object')
  assert.equal(objects.length, parts.length)
  const ids = objects.map((o) => o.attrs.id)
  assert.equal(new Set(ids).size, ids.length, 'object ids are unique')
  const resourceIds = resources.children.map((c) => c.attrs.id)
  assert.equal(new Set(resourceIds).size, resourceIds.length, 'ids are unique across all resources')
  assert.deepEqual(objects.map((o) => o.attrs.name), ['lithophane', 'base', 'lid'])

  objects.forEach((obj, i) => {
    assert.equal(obj.attrs.type, 'model')
    const mesh = child(obj, 'mesh')!
    const vertices = child(mesh, 'vertices')!.children
    const triangles = child(mesh, 'triangles')!.children
    assert.equal(vertices.length, parts[i].positions.length / 3, `${obj.attrs.name} vertex count`)
    assert.equal(triangles.length, parts[i].indices.length / 3, `${obj.attrs.name} triangle count`)
    vertices.forEach((v, k) => {
      for (const [axis, offset] of [['x', 0], ['y', 1], ['z', 2]] as const) {
        const parsed = Number(v.attrs[axis])
        assert.ok(Number.isFinite(parsed))
        assert.ok(Math.abs(parsed - parts[i].positions[k * 3 + offset]) < 1e-5, `${obj.attrs.name} vertex ${k}`)
      }
    })
    triangles.forEach((t, k) => {
      const tri = [Number(t.attrs.v1), Number(t.attrs.v2), Number(t.attrs.v3)]
      assert.deepEqual(tri, [...parts[i].indices.slice(k * 3, k * 3 + 3)], 'triangle indices and winding unchanged')
      assert.ok(tri.every((idx) => Number.isInteger(idx) && idx >= 0 && idx < vertices.length), 'index in range')
    })
  })
})

test('3MF plain: duplicate part names are made unique', async () => {
  const parts = [makeBox(10, 10, 10, 'base'), makeBox(10, 10, 10, 'base'), makeBox(10, 10, 10, 'base')]
  const model = parseModel(readZip(await buildThreeMf(lamp(parts), FIXED)))
  const names = findAll(model, 'object').map((o) => o.attrs.name)
  assert.equal(new Set(names).size, 3)
})

test('3MF plain: colours come from the part colour hint and fall back safely', async () => {
  const parts = [makeBox(10, 10, 10, 'lithophane', '#e8e0d0'), makeBox(10, 10, 10, 'base', 'not-a-colour'), makeBox(10, 10, 10, 'lid', '#11223344')]
  const model = parseModel(readZip(await buildThreeMf(lamp(parts), FIXED)))
  const bases = findAll(model, 'base')
  assert.deepEqual(bases.map((b) => b.attrs.displaycolor), ['#E8E0D0FF', '#C8C8C8FF', '#11223344'])
  const group = findAll(model, 'basematerials')[0]
  const objects = findAll(model, 'object')
  objects.forEach((o, i) => {
    assert.equal(o.attrs.pid, group.attrs.id)
    assert.equal(o.attrs.pindex, String(i))
  })
})

test('3MF plain: build items reference existing objects with valid 12-number transforms', async () => {
  const parts = sample()
  const model = parseModel(readZip(await buildThreeMf(lamp(parts), FIXED)))
  const objectIds = new Set(findAll(model, 'object').map((o) => o.attrs.id))
  const items = findAll(child(model, 'build')!, 'item')
  assert.equal(items.length, parts.length)
  const used = new Set<string>()
  for (const item of items) {
    assert.ok(objectIds.has(item.attrs.objectid), 'item references an existing object')
    assert.ok(!used.has(item.attrs.objectid), 'each object is placed once')
    used.add(item.attrs.objectid)
    const numbers = item.attrs.transform.split(' ').map(Number)
    assert.equal(numbers.length, 12)
    assert.ok(numbers.every(Number.isFinite))
  }
})

test('3MF plain: parts rest on the plate, do not overlap, keep the gap and are centred on the bed', async () => {
  const parts = sample()
  const model = parseModel(readZip(await buildThreeMf(lamp(parts), { ...FIXED, gapMm: 10, bedSizeMm: 256 })))
  const items = findAll(child(model, 'build')!, 'item')
  const boxes = items.map((item, i) => {
    const m = item.attrs.transform.split(' ').map(Number)
    return boundsOf(applyTransform(parts[i].positions, m))
  })
  for (const b of boxes) {
    assert.ok(Math.abs(b.min[2]) < 1e-4, 'part rests on z = 0')
  }
  for (let i = 1; i < boxes.length; i++) {
    const gap = boxes[i].min[0] - boxes[i - 1].max[0]
    assert.ok(Math.abs(gap - 10) < 1e-3, `gap between parts ${i - 1} and ${i} is ${gap}`)
  }
  const minX = Math.min(...boxes.map((b) => b.min[0]))
  const maxX = Math.max(...boxes.map((b) => b.max[0]))
  assert.ok(Math.abs((minX + maxX) / 2 - 128) < 1e-3, 'arrangement is centred on the bed (x)')
  for (const b of boxes) assert.ok(Math.abs((b.min[1] + b.max[1]) / 2 - 128) < 1e-3, 'centred on the bed (y)')
})

test('3MF plain: dimensions and volume are preserved by the placement transform', async () => {
  const parts = sample()
  const model = parseModel(readZip(await buildThreeMf(lamp(parts), FIXED)))
  const items = findAll(child(model, 'build')!, 'item')
  items.forEach((item, i) => {
    const m = item.attrs.transform.split(' ').map(Number)
    const moved = applyTransform(parts[i].positions, m)
    const before = boundsOf(parts[i].positions)
    const after = boundsOf(moved)
    for (let k = 0; k < 3; k++) {
      assert.ok(Math.abs(after.max[k] - after.min[k] - (before.max[k] - before.min[k])) < 1e-3, `${parts[i].name} size axis ${k}`)
    }
    const v0 = signedVolumeIndexed(parts[i].positions, parts[i].indices)
    const v1 = signedVolumeIndexed(moved, parts[i].indices)
    assert.ok(Math.abs(v0 - v1) < 1e-2 * Math.abs(v0) + 1e-3, 'volume unchanged')
    assert.ok(v1 > 0)
  })
})

test('3MF plain: print-orientation rotation about X keeps shape, rests on z = 0 and stays a proper rotation', async () => {
  const parts = [makeBox(60, 4, 80, 'lithophane'), makeCylinder(25, 12, 48, 'base')]
  const opts = { ...FIXED, partRotationXDeg: { lithophane: 90 } as const }
  const model = parseModel(readZip(await buildThreeMf(lamp(parts), opts)))
  const items = findAll(child(model, 'build')!, 'item')
  const m = items[0].attrs.transform.split(' ').map(Number)
  const moved = applyTransform(parts[0].positions, m)
  const b = boundsOf(moved)
  // 60 x 4 x 80 box rotated 90 degrees about X becomes 60 wide, 80 deep, 4 tall.
  assert.ok(Math.abs(b.max[0] - b.min[0] - 60) < 1e-3)
  assert.ok(Math.abs(b.max[1] - b.min[1] - 80) < 1e-3)
  assert.ok(Math.abs(b.max[2] - b.min[2] - 4) < 1e-3)
  assert.ok(Math.abs(b.min[2]) < 1e-3, 'rests on the plate')
  // Rotation matrix has determinant +1 (no mirroring, so winding stays outward).
  const det = m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6])
  assert.ok(Math.abs(det - 1) < 1e-9, `determinant ${det}`)
  assert.ok(signedVolumeIndexed(moved, parts[0].indices) > 0)
})

test('3MF plain: parsed-back parts (through the placement) pass the Giftora mesh validator', async () => {
  const parts = sample()
  const model = parseModel(readZip(await buildThreeMf(lamp(parts), { ...FIXED, partRotationXDeg: { lithophane: 90 } })))
  const objects = findAll(model, 'object')
  const items = findAll(child(model, 'build')!, 'item')
  objects.forEach((obj, i) => {
    const mesh = child(obj, 'mesh')!
    const positions = new Float32Array(child(mesh, 'vertices')!.children.flatMap((v) => [Number(v.attrs.x), Number(v.attrs.y), Number(v.attrs.z)]))
    const indices = child(mesh, 'triangles')!.children.flatMap((t) => [Number(t.attrs.v1), Number(t.attrs.v2), Number(t.attrs.v3)])
    const placed = Float32Array.from(applyTransform(positions, items[i].attrs.transform.split(' ').map(Number)))
    const analysis = analyzeMesh(toGeometry(placed, indices))
    assert.equal(analysis.status, 'VALID', `${obj.attrs.name}: ${analysis.issues.map((x) => x.message).join('; ')}`)
    assert.equal(analysis.openEdgeCount, 0)
    assert.equal(analysis.nonManifoldEdgeCount, 0)
  })
})

test('3MF plain: project settings are written only when supplied', async () => {
  const without = readZip(await buildThreeMf(lamp(sample()), FIXED))
  assert.ok(!without.some((f) => f.path.startsWith('Metadata/')), 'no Metadata folder by default')

  const json = JSON.stringify({ layer_height: '0.12' })
  const withSettings = readZip(await buildThreeMf(lamp(sample()), { ...FIXED, projectSettingsJson: json }))
  assert.equal(text(byPath(withSettings, 'Metadata/project_settings.config')), json)
  const overrides = findAll(parseXml(text(byPath(withSettings, '[Content_Types].xml'))), 'Override')
  assert.ok(overrides.some((o) => o.attrs.PartName === '/Metadata/project_settings.config'))
})

test('3MF: layout plan warns when the parts cannot fit the bed', () => {
  const wide = [makeBox(200, 10, 10, 'lithophane'), makeBox(200, 10, 10, 'base')]
  const plan = planLayout(wide, { bedSizeMm: 256 })
  assert.equal(plan.placements.length, 2)
  assert.ok(plan.warnings.some((w) => /bed/.test(w)))
  assert.equal(planLayout(sample()).warnings.length, 0)
})

test('3MF: identical input produces identical bytes', async () => {
  const a = await buildThreeMf(lamp(sample()), FIXED)
  const b = await buildThreeMf(lamp(sample()), FIXED)
  assert.equal(Buffer.compare(Buffer.from(a), Buffer.from(b)), 0)
})

test('3MF: empty, NaN and broken input are rejected with an ExportError', async () => {
  await assert.rejects(buildThreeMf(lamp([])), (e: unknown) => e instanceof ExportError && e.code === 'EMPTY')
  const box = makeBox(10, 10, 10)
  const nan = { ...box, positions: box.positions.map((v, i) => (i === 3 ? NaN : v)) }
  await assert.rejects(buildThreeMf(lamp([nan])), (e: unknown) => e instanceof ExportError && e.code === 'INVALID_MESH')
  const badIndex = { ...box, indices: new Uint32Array([0, 1, 50]) }
  await assert.rejects(buildThreeMf(lamp([badIndex])), (e: unknown) => e instanceof ExportError && e.code === 'INVALID_MESH')
})

test('3MF slicer-style layout (opt-in): structure only, NOT verified in a slicer', async () => {
  const parts = sample()
  const files = readZip(
    await buildThreeMf(lamp(parts), { ...FIXED, layout: 'bambu', objectSettings: { sparse_infill_density: '100%' } }),
  )
  const paths = files.map((f) => f.path)
  for (const required of [
    '[Content_Types].xml',
    '_rels/.rels',
    '3D/3dmodel.model',
    '3D/_rels/3dmodel.model.rels',
    'Metadata/model_settings.config',
    '3D/Objects/object_1.model',
    '3D/Objects/object_2.model',
    '3D/Objects/object_3.model',
  ]) {
    assert.ok(paths.includes(required), `missing ${required}`)
  }
  assert.equal(paths[0], '[Content_Types].xml')
  assert.ok(!paths.some((p) => p === 'Metadata/project_settings.config'), 'no profile unless supplied')

  const root = parseModel(files)
  assert.equal(root.attrs.unit, 'millimeter')
  assert.equal(root.attrs.requiredextensions, 'p')
  const rootObjects = findAll(child(root, 'resources')!, 'object')
  assert.equal(rootObjects.length, parts.length)
  const uuids = [...findAll(root, 'object'), ...findAll(root, 'component'), ...findAll(root, 'item'), ...findAll(root, 'build')].map((n) => n.attrs['p:UUID'])
  assert.ok(uuids.every((u) => /^[0-9a-f]{8}-61cb-4c03-9d28-80fed5dfa1dc$/.test(u)))
  assert.equal(new Set(uuids).size, uuids.length, 'identifiers are unique')

  // Every component points at a mesh file that exists and contains the expected mesh.
  const rels = findAll(parseXml(text(byPath(files, '3D/_rels/3dmodel.model.rels'))), 'Relationship')
  rootObjects.forEach((obj, i) => {
    const comp = findAll(obj, 'component')[0]
    const target = comp.attrs['p:path'].replace(/^\//, '')
    assert.ok(paths.includes(target))
    assert.ok(rels.some((r) => r.attrs.Target === `/${target}` && r.attrs.Type === REL_MODEL))
    const sub = parseXml(text(byPath(files, target)))
    const mesh = findAll(sub, 'mesh')[0]
    assert.equal(child(mesh, 'triangles')!.children.length, parts[i].indices.length / 3)
  })

  const items = findAll(child(root, 'build')!, 'item')
  const rootIds = new Set(rootObjects.map((o) => o.attrs.id))
  assert.equal(items.length, parts.length)
  items.forEach((item) => {
    assert.ok(rootIds.has(item.attrs.objectid))
    assert.equal(item.attrs.printable, '1')
  })

  const settings = parseXml(text(byPath(files, 'Metadata/model_settings.config')))
  assert.equal(findAll(settings, 'plate').length, parts.length, 'one plate per object')
  const settingObjects = findAll(settings, 'object')
  assert.equal(settingObjects.length, parts.length)
  for (const so of settingObjects) {
    assert.ok(rootIds.has(so.attrs.id))
    const meta = Object.fromEntries(so.children.filter((c) => c.name === 'metadata').map((c) => [c.attrs.key, c.attrs.value]))
    assert.ok(meta.name)
    assert.equal(meta.extruder, '1')
    assert.equal(meta.sparse_infill_density, '100%')
    assert.equal(findAll(so, 'part')[0].attrs.subtype, 'normal_part')
  }
  const instances = findAll(settings, 'model_instance')
  for (const inst of instances) {
    const meta = Object.fromEntries(inst.children.map((c) => [c.attrs.key, c.attrs.value]))
    assert.ok(rootIds.has(meta.object_id))
    assert.equal(meta.instance_id, '0')
  }
})

test('3MF slicer-style layout: plates are laid out 1.2 x bed apart on a grid', () => {
  const parts = [makeBox(10, 10, 10, 'lithophane'), makeBox(10, 10, 10, 'base'), makeBox(10, 10, 10, 'lid')]
  const plan = planLayout(parts, { layout: 'bambu', bedSizeMm: 256 })
  // Three objects -> 2 columns. Object centres sit at their plate centre.
  const centre = (i: number): [number, number] => {
    const p = plan.placements[i]
    const b = boundsOf(applyTransform(parts[i].positions, p.matrix))
    return [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2]
  }
  assert.ok(Math.abs(centre(0)[0] - 128) < 1e-3 && Math.abs(centre(0)[1] - 128) < 1e-3)
  assert.ok(Math.abs(centre(1)[0] - (128 + 1.2 * 256)) < 1e-3)
  assert.ok(Math.abs(centre(2)[0] - 128) < 1e-3 && Math.abs(centre(2)[1] - (128 - 1.2 * 256)) < 1e-3)
})
