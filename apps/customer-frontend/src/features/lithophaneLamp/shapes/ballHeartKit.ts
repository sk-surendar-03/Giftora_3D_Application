import type { ParamDef } from '../types'

// Parameter builders for the ball and heart definitions. These mirror the helpers in registry.ts
// (which are private to that file) so the two shapes can be written without editing it.

export const num = (
  key: string,
  label: string,
  group: ParamDef['group'],
  unit: string,
  min: number,
  max: number,
  step: number,
  def: number,
  help?: string
): ParamDef => ({ kind: 'number', key, label, group, unit, min, max, step, default: def, help })

export const sel = (
  key: string,
  label: string,
  group: ParamDef['group'],
  options: [string, string][],
  def: string,
  help?: string
): ParamDef => ({
  kind: 'select',
  key,
  label,
  group,
  options: options.map(([value, text]) => ({ value, label: text })),
  default: def,
  help,
})

export const tog = (key: string, label: string, group: ParamDef['group'], def: boolean, help?: string): ParamDef => ({
  kind: 'toggle',
  key,
  label,
  group,
  default: def,
  help,
})

// The lithophane settings every shape shares (the keys are read by thicknessSettings in common.ts).
export function lithophaneParams(): ParamDef[] {
  return [
    num('minThicknessMm', 'Thinnest area', 'lithophane', 'mm', 0.3, 3, 0.1, 1.0, 'Brightest parts of the photo'),
    num('maxThicknessMm', 'Thickest area', 'lithophane', 'mm', 1.5, 8, 0.1, 3.2, 'Darkest parts of the photo'),
    num('marginMm', 'Picture border', 'lithophane', 'mm', 1, 10, 0.5, 2, 'Solid edge around the picture'),
    sel(
      'curve',
      'Brightness curve',
      'lithophane',
      [
        ['light', 'Matches the photo'],
        ['linear', 'Simple ramp'],
      ],
      'light'
    ),
    sel(
      'photoFit',
      'Photo fit',
      'lithophane',
      [
        ['cover', 'Fill the picture'],
        ['contain', 'Whole photo'],
      ],
      'cover'
    ),
    sel(
      'quality',
      'Detail',
      'lithophane',
      [
        ['preview', 'Quick preview'],
        ['draft', 'Draft'],
        ['normal', 'Normal'],
        ['fine', 'Fine'],
      ],
      'normal'
    ),
  ]
}

// Base for a lamp with a light: height, recess for a flat LED puck, groove the lamp stands in,
// the cable hole and the channel under the base (the keys are read by baseSettings in common.ts).
export function lampBaseParams(grooveDefault: number, rimMax = 20, rimDefault = 4): ParamDef[] {
  return [
    num('baseHeightMm', 'Base height', 'base', 'mm', 5, 60, 1, 10),
    num('lampDiameterMm', 'Light recess diameter', 'base', 'mm', 20, 200, 1, 64, 'Round recess for a flat LED puck'),
    num('lampSeatDepthMm', 'Light recess depth', 'base', 'mm', 0, 20, 0.5, 1),
    num('grooveDepthMm', 'Groove depth', 'base', 'mm', 1, 10, 0.5, grooveDefault, 'How deep the lamp stands in the base'),
    num('baseRimMm', 'Base rim', 'base', 'mm', 2, rimMax, 1, rimDefault, 'Solid edge of the base around the groove'),
    sel(
      'cableMode',
      'Cable hole',
      'base',
      [
        ['bottom', 'Through the bottom'],
        ['side', 'Out the side'],
        ['none', 'None'],
      ],
      'bottom'
    ),
    tog('cableChannel', 'Cable channel under the base', 'base', true),
  ]
}

// Removes zero-area triangles left behind by a boolean operation. Such a triangle has three
// points on one line; its middle vertex is merged into the nearer end, which removes the sliver
// and leaves the surface where it was. Meshes without slivers are returned untouched.
const SLIVER_HEIGHT_MM = 0.02

export function collapseSlivers(
  mesh: { positions: Float32Array; indices: Uint32Array },
  areaEpsilon = 1e-6
): { positions: Float32Array; indices: Uint32Array } {
  const P = mesh.positions
  const count = P.length / 3
  let indices = mesh.indices

  for (let pass = 0; pass < 3; pass++) {
    const parent = new Int32Array(count)
    for (let i = 0; i < count; i++) parent[i] = i
    const find = (i: number): number => {
      while (parent[i] !== i) {
        parent[i] = parent[parent[i]]
        i = parent[i]
      }
      return i
    }
    let found = 0
    for (let t = 0; t < indices.length; t += 3) {
      const a = find(indices[t])
      const b = find(indices[t + 1])
      const c = find(indices[t + 2])
      if (a === b || b === c || a === c) continue
      const ux = P[b * 3] - P[a * 3]
      const uy = P[b * 3 + 1] - P[a * 3 + 1]
      const uz = P[b * 3 + 2] - P[a * 3 + 2]
      const vx = P[c * 3] - P[a * 3]
      const vy = P[c * 3 + 1] - P[a * 3 + 1]
      const vz = P[c * 3 + 2] - P[a * 3 + 2]
      const nx = uy * vz - uz * vy
      const ny = uz * vx - ux * vz
      const nz = ux * vy - uy * vx
      const area = 0.5 * Math.sqrt(nx * nx + ny * ny + nz * nz)
      const d = (i: number, j: number) => Math.hypot(P[i * 3] - P[j * 3], P[i * 3 + 1] - P[j * 3 + 1], P[i * 3 + 2] - P[j * 3 + 2])
      const dab = d(a, b)
      const dbc = d(b, c)
      const dca = d(c, a)
      // A sliver has (almost) no area, or is thinner than SLIVER_HEIGHT_MM across its longest edge.
      if (area >= areaEpsilon && (2 * area) / Math.max(dab, dbc, dca) >= SLIVER_HEIGHT_MM) continue
      // The vertex opposite the longest edge is the middle one.
      let middle = a
      let e1 = b
      let e2 = c
      if (dab >= dbc && dab >= dca) {
        middle = c
        e1 = a
        e2 = b
      } else if (dbc >= dab && dbc >= dca) {
        middle = a
        e1 = b
        e2 = c
      } else {
        middle = b
        e1 = c
        e2 = a
      }
      parent[middle] = d(middle, e1) <= d(middle, e2) ? e1 : e2
      found++
    }
    if (found === 0) break

    const remap = new Int32Array(count).fill(-1)
    const outPositions = new Float32Array(P.length)
    const outIndices = new Uint32Array(indices.length)
    let vertices = 0
    let used = 0
    for (let t = 0; t < indices.length; t += 3) {
      const a = find(indices[t])
      const b = find(indices[t + 1])
      const c = find(indices[t + 2])
      if (a === b || b === c || a === c) continue
      for (let k = 0; k < 3; k++) {
        const v = k === 0 ? a : k === 1 ? b : c
        if (remap[v] < 0) {
          remap[v] = vertices++
          outPositions[remap[v] * 3] = P[v * 3]
          outPositions[remap[v] * 3 + 1] = P[v * 3 + 1]
          outPositions[remap[v] * 3 + 2] = P[v * 3 + 2]
        }
        outIndices[used++] = remap[v]
      }
    }
    return collapseSlivers(
      { positions: outPositions.slice(0, vertices * 3), indices: outIndices.slice(0, used) },
      areaEpsilon
    )
  }
  return { positions: P, indices }
}
