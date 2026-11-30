import type { Manifold, ManifoldToplevel } from 'manifold-3d'
import { weldAndClean } from './meshBuilder'

// The geometry kernel (manifold-3d, a WASM library) is loaded once per worker. How it is loaded
// differs by environment, so the loader is injected: the worker entry registers one that fetches
// /manifold.wasm (the file Giftora already serves from public/), tests register a Node one.

export type ManifoldLoader = () => Promise<ManifoldToplevel>

let loader: ManifoldLoader | null = null
let loaded: Promise<ManifoldToplevel> | null = null

export function setManifoldLoader(fn: ManifoldLoader): void {
  loader = fn
  loaded = null
}

export function getManifold(): Promise<ManifoldToplevel> {
  if (!loader) return Promise.reject(new Error('The 3D geometry engine is not configured.'))
  if (!loaded) {
    loaded = loader().catch((err) => {
      loaded = null
      throw err
    })
  }
  return loaded
}

interface Deletable {
  delete(): void
}

// WASM objects are not garbage collected. Everything created while building one lamp is tracked
// here and freed together, so repeated edits never leak memory inside the worker.
export class Scope {
  private items: Deletable[] = []

  track<T extends Deletable>(item: T): T {
    this.items.push(item)
    return item
  }

  dispose(): void {
    for (const item of this.items) {
      try {
        item.delete()
      } catch {
        // already freed
      }
    }
    this.items = []
  }
}

export interface RawMesh {
  positions: Float32Array
  indices: Uint32Array
}

// Merges edges shorter than this (mm). Exact boolean results can leave hairline slivers where a cut
// plane passes within a few microns of a circle's vertex; removing them keeps the mesh clean.
const SLIVER_TOLERANCE_MM = 0.02

export function manifoldToMesh(solid: Manifold): RawMesh {
  const cleaned = solid.simplify(SLIVER_TOLERANCE_MM)
  try {
    const mesh = cleaned.getMesh()
    const stride = mesh.numProp
    const count = mesh.vertProperties.length / stride
    const positions = new Float32Array(count * 3)
    for (let v = 0; v < count; v++) {
      positions[v * 3] = mesh.vertProperties[v * stride]
      positions[v * 3 + 1] = mesh.vertProperties[v * stride + 1]
      positions[v * 3 + 2] = mesh.vertProperties[v * stride + 2]
    }
    return weldAndClean(positions, Uint32Array.from(mesh.triVerts), SLIVER_TOLERANCE_MM)
  } finally {
    cleaned.delete()
  }
}

export function circleSegments(radiusMm: number): number {
  return Math.max(48, Math.min(256, Math.ceil((2 * Math.PI * radiusMm) / 1.2)))
}

// Small CSG toolbox bound to one scope. All coordinates are millimetres, Z up.
export class Solids {
  constructor(
    readonly wasm: ManifoldToplevel,
    readonly scope: Scope
  ) {}

  private t<T extends Deletable>(item: T): T {
    return this.scope.track(item)
  }

  // Axis-aligned box from min to max corners.
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): Manifold {
    const b = this.t(this.wasm.Manifold.cube([x1 - x0, y1 - y0, z1 - z0], false))
    return this.t(b.translate([x0, y0, z0]))
  }

  // Vertical cylinder from z0 to z1 centred on (cx, cy).
  cylinder(cx: number, cy: number, radius: number, z0: number, z1: number, segments?: number): Manifold {
    const c = this.t(this.wasm.Manifold.cylinder(z1 - z0, radius, radius, segments ?? circleSegments(radius), false))
    return this.t(c.translate([cx, cy, z0]))
  }

  // Cylinder lying along the Y axis from y0 to y1, centred on x = cx, z = cz.
  cylinderY(cx: number, cz: number, radius: number, y0: number, y1: number, segments?: number): Manifold {
    const c = this.t(this.wasm.Manifold.cylinder(y1 - y0, radius, radius, segments ?? circleSegments(radius), false))
    const r = this.t(c.rotate([90, 0, 0]))
    return this.t(r.translate([cx, y1, cz]))
  }

  // Extrusion of a counter-clockwise polygon (list of [x, y]) from z0 to z1.
  prism(points: [number, number][], z0: number, z1: number): Manifold {
    const e = this.t(this.wasm.Manifold.extrude([points], z1 - z0))
    return this.t(e.translate([0, 0, z0]))
  }

  union(a: Manifold, b: Manifold): Manifold {
    return this.t(a.add(b))
  }

  subtract(a: Manifold, b: Manifold): Manifold {
    return this.t(a.subtract(b))
  }

  intersect(a: Manifold, b: Manifold): Manifold {
    return this.t(a.intersect(b))
  }

  // Subtracts every cutter from the solid, in order.
  cut(solid: Manifold, cutters: Manifold[]): Manifold {
    let out = solid
    for (const c of cutters) out = this.subtract(out, c)
    return out
  }
}

export function roundedRectPoints(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  radius: number,
  segmentsPerCorner = 10
): [number, number][] {
  const r = Math.max(0, Math.min(radius, (x1 - x0) / 2 - 1e-3, (y1 - y0) / 2 - 1e-3))
  if (r <= 0) {
    return [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ]
  }
  const corners: [number, number, number][] = [
    [x1 - r, y0 + r, -90],
    [x1 - r, y1 - r, 0],
    [x0 + r, y1 - r, 90],
    [x0 + r, y0 + r, 180],
  ]
  const points: [number, number][] = []
  for (const [cx, cy, start] of corners) {
    for (let s = 0; s <= segmentsPerCorner; s++) {
      const a = ((start + (90 * s) / segmentsPerCorner) * Math.PI) / 180
      points.push([cx + r * Math.cos(a), cy + r * Math.sin(a)])
    }
  }
  return points
}
