/*
 * Derived from Lithobox Creator (https://github.com/Joly0/lithobox-creator), src/ui/viewer.ts,
 * src/ui/printlayout.ts and src/ui/lamplight.ts, licensed AGPL-3.0-or-later. See
 * ../../LICENSE-AGPL and ../../THIRD_PARTY.md. Modified for Giftora: plain JS, helpers only.
 */
import * as THREE from 'three'

/** Faces meeting at more than this angle get an outline. Curved walls (small facets) don't. */
export const EDGE_ANGLE = 28

// Colours of the parts in the viewer (Lithobox's palette).
export const PART_COLORS = { lid: '#e9a23b', base: '#c9ccd3', frame: '#8f93a3', loop: '#e9a23b', lamp: '#8fb7ff', shade: '#fff4dc', lithophane: '#fff4dc' }

// Lithobox's explode vectors for the cylinder (mm at slider = 1).
export const CYLINDER_EXPLODE = { lithophane: [0, 0, 60], lid: [0, 0, 120], base: [0, 0, 0], lamp: [0, 0, 20] }

export function addLights(scene) {
  const hemi = new THREE.HemisphereLight(0xffffff, 0x8a8f99, 1.6)
  scene.add(hemi)
  const key = new THREE.DirectionalLight(0xffffff, 1.6)
  key.position.set(1, -1.4, 2)
  scene.add(key)
  const rim = new THREE.DirectionalLight(0xffffff, 0.6)
  rim.position.set(-1.5, 1, 0.5)
  scene.add(rim)
  return [hemi, key, rim].map((light) => ({ light, base: light.intensity }))
}

/** A floor grid twice the model's size, like a slicer's, lying in the XY plane. */
export function makeGrid(size) {
  const s = Math.ceil((Math.max(size.x, size.y) * 2) / 10) * 10
  const grid = new THREE.GridHelper(s, s / 10, 0x9aa0aa, 0xd0d3d8)
  grid.rotation.x = Math.PI / 2
  grid.material.transparent = true
  grid.material.opacity = 0.5
  return grid
}

/** Plates in a grid, a fifth of the bed apart, centred on the origin. */
export function plateGrid(count, bed = [256, 256]) {
  const cols = Math.max(1, Math.ceil(Math.sqrt(count)))
  const rows = Math.ceil(count / cols)
  const [px, py] = [bed[0] * 1.2, bed[1] * 1.2]
  const ox = ((Math.min(count, cols) - 1) * px) / 2
  const oy = ((rows - 1) * py) / 2
  return Array.from({ length: count }, (_, i) => ({ x: (i % cols) * px - ox, y: oy - Math.floor(i / cols) * py, width: bed[0], depth: bed[1] }))
}

/** A build plate like a slicer's: light sheet, 10 mm grid and an outline. */
export function makePlate(p) {
  const group = new THREE.Group()
  const sheet = new THREE.Mesh(
    new THREE.PlaneGeometry(p.width, p.depth),
    new THREE.MeshBasicMaterial({ color: 0x9aa0aa, transparent: true, opacity: 0.18, depthWrite: false })
  )
  sheet.position.set(p.x, p.y, -0.1)
  const size = Math.max(p.width, p.depth)
  const grid = new THREE.GridHelper(size, Math.round(size / 10), 0x9aa0aa, 0xd0d3d8)
  grid.rotation.x = Math.PI / 2
  grid.position.set(p.x, p.y, -0.05)
  grid.material.transparent = true
  grid.material.opacity = 0.5
  const [w, d] = [p.width / 2, p.depth / 2]
  const edge = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-w, -d, 0), new THREE.Vector3(w, -d, 0), new THREE.Vector3(w, d, 0), new THREE.Vector3(-w, d, 0)]),
    new THREE.LineBasicMaterial({ color: 0x6b7280 })
  )
  edge.position.set(p.x, p.y, -0.04)
  group.add(sheet, grid, edge)
  return group
}

/** Bounds of positions after turning them by `deg` about X (the print rotation). */
export function rotatedBounds(positions, deg) {
  const a = (deg * Math.PI) / 180
  const c = Math.cos(a)
  const s = Math.sin(a)
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]
    const y = positions[i + 1] * c - positions[i + 2] * s
    const z = positions[i + 1] * s + positions[i + 2] * c
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
    if (z < z0) z0 = z
  }
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, minZ: z0 }
}

/** Re-centre a camera on a box, looking from the front-left-above like Lithobox does. */
export function frameCamera(camera, controls, box) {
  const size = box.getSize(new THREE.Vector3())
  const centre = box.getCenter(new THREE.Vector3())
  const r = size.length() / 2
  // fit the narrower of the two view angles (portrait phones are narrow)
  const vfov = (camera.fov * Math.PI) / 180
  const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect)
  const dist = (r / Math.sin(Math.min(vfov, hfov) / 2)) * 1.28
  camera.position.copy(centre).add(new THREE.Vector3(0.9, -1.3, 0.42).normalize().multiplyScalar(dist))
  camera.near = dist / 100
  camera.far = dist * 20
  camera.updateProjectionMatrix()
  controls.target.copy(centre)
  controls.update()
}
