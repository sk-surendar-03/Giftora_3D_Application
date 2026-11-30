// A small growable triangle mesh. Triangles are given an "outward hint" direction and are
// wound counter-clockwise as seen from outside, so every builder only has to say which side
// of each triangle faces away from the solid.

export class MeshBuilder {
  private pos: Float32Array
  private idx: Uint32Array
  private vertexCount = 0
  private indexCount = 0

  constructor(vertexCapacity = 1024, triangleCapacity = 2048) {
    this.pos = new Float32Array(vertexCapacity * 3)
    this.idx = new Uint32Array(triangleCapacity * 3)
  }

  get vertices(): number {
    return this.vertexCount
  }

  get triangles(): number {
    return this.indexCount / 3
  }

  vertex(x: number, y: number, z: number): number {
    if ((this.vertexCount + 1) * 3 > this.pos.length) {
      const next = new Float32Array(this.pos.length * 2)
      next.set(this.pos)
      this.pos = next
    }
    const o = this.vertexCount * 3
    this.pos[o] = x
    this.pos[o + 1] = y
    this.pos[o + 2] = z
    return this.vertexCount++
  }

  px(i: number): number {
    return this.pos[i * 3]
  }
  py(i: number): number {
    return this.pos[i * 3 + 1]
  }
  pz(i: number): number {
    return this.pos[i * 3 + 2]
  }

  // Adds triangle (a, b, c), swapping b and c when its normal points against (hx, hy, hz).
  // A triangle with no area is skipped rather than stored.
  tri(a: number, b: number, c: number, hx: number, hy: number, hz: number): void {
    const p = this.pos
    const ax = p[a * 3]
    const ay = p[a * 3 + 1]
    const az = p[a * 3 + 2]
    const ux = p[b * 3] - ax
    const uy = p[b * 3 + 1] - ay
    const uz = p[b * 3 + 2] - az
    const vx = p[c * 3] - ax
    const vy = p[c * 3 + 1] - ay
    const vz = p[c * 3 + 2] - az
    const nx = uy * vz - uz * vy
    const ny = uz * vx - ux * vz
    const nz = ux * vy - uy * vx
    if (nx === 0 && ny === 0 && nz === 0) return
    const facing = nx * hx + ny * hy + nz * hz
    if (this.indexCount + 3 > this.idx.length) {
      const next = new Uint32Array(this.idx.length * 2)
      next.set(this.idx)
      this.idx = next
    }
    const o = this.indexCount
    this.idx[o] = a
    if (facing >= 0) {
      this.idx[o + 1] = b
      this.idx[o + 2] = c
    } else {
      this.idx[o + 1] = c
      this.idx[o + 2] = b
    }
    this.indexCount += 3
  }

  // Quad (a, b, c, d) in boundary order, split on the a-c diagonal.
  quad(a: number, b: number, c: number, d: number, hx: number, hy: number, hz: number): void {
    this.tri(a, b, c, hx, hy, hz)
    this.tri(a, c, d, hx, hy, hz)
  }

  // Triangulates the strip between two chains that run in the same direction and are joined at
  // both ends. The chains may have different lengths (the shorter one is fanned across the longer).
  strip(p: number[], q: number[], hx: number, hy: number, hz: number): void {
    let i = 0
    let j = 0
    const pEnd = p.length - 1
    const qEnd = q.length - 1
    while (i < pEnd || j < qEnd) {
      const advanceP = j >= qEnd || (i < pEnd && (i + 1) / pEnd <= (j + 1) / qEnd)
      if (advanceP) {
        this.tri(p[i], q[j], p[i + 1], hx, hy, hz)
        i++
      } else {
        this.tri(p[i], q[j], q[j + 1], hx, hy, hz)
        j++
      }
    }
  }

  build(): { positions: Float32Array; indices: Uint32Array } {
    return {
      positions: this.pos.slice(0, this.vertexCount * 3),
      indices: this.idx.slice(0, this.indexCount),
    }
  }
}

// Merges vertices that are closer than `epsilon` and drops the triangles that collapse as a
// result. Used on boolean output, where a cut plane that passes within microns of a circle's
// vertex can leave a hairline sliver. Only suitable for meshes whose real features are far larger
// than `epsilon`.
export function weldAndClean(
  positions: Float32Array,
  indices: Uint32Array,
  epsilon: number
): { positions: Float32Array; indices: Uint32Array } {
  const count = positions.length / 3
  const cell = epsilon
  const buckets = new Map<string, number[]>()
  const target = new Int32Array(count).fill(-1)
  const key = (x: number, y: number, z: number) => `${x},${y},${z}`

  for (let v = 0; v < count; v++) {
    const x = positions[v * 3]
    const y = positions[v * 3 + 1]
    const z = positions[v * 3 + 2]
    const cx = Math.floor(x / cell)
    const cy = Math.floor(y / cell)
    const cz = Math.floor(z / cell)
    let found = -1
    search: for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const list = buckets.get(key(cx + dx, cy + dy, cz + dz))
          if (!list) continue
          for (const w of list) {
            const ex = positions[w * 3] - x
            const ey = positions[w * 3 + 1] - y
            const ez = positions[w * 3 + 2] - z
            if (ex * ex + ey * ey + ez * ez <= epsilon * epsilon) {
              found = w
              break search
            }
          }
        }
      }
    }
    if (found >= 0) {
      target[v] = found
    } else {
      target[v] = v
      const k = key(cx, cy, cz)
      const list = buckets.get(k)
      if (list) list.push(v)
      else buckets.set(k, [v])
    }
  }

  const remap = new Int32Array(count).fill(-1)
  let next = 0
  const outPositions: number[] = []
  const outIndices: number[] = []
  for (let t = 0; t < indices.length; t += 3) {
    const a = target[indices[t]]
    const b = target[indices[t + 1]]
    const c = target[indices[t + 2]]
    if (a === b || b === c || a === c) continue
    for (const v of [a, b, c]) {
      if (remap[v] < 0) {
        remap[v] = next++
        outPositions.push(positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2])
      }
      outIndices.push(remap[v])
    }
  }
  return { positions: Float32Array.from(outPositions), indices: Uint32Array.from(outIndices) }
}

export interface Bounds {
  min: [number, number, number]
  max: [number, number, number]
}

export function boundsOf(parts: { positions: Float32Array }[]): Bounds {
  const min: [number, number, number] = [Infinity, Infinity, Infinity]
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity]
  for (const part of parts) {
    const p = part.positions
    for (let i = 0; i < p.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        const v = p[i + k]
        if (v < min[k]) min[k] = v
        if (v > max[k]) max[k] = v
      }
    }
  }
  return { min, max }
}

export function signedVolume(positions: Float32Array, indices: Uint32Array): number {
  let sum = 0
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t] * 3
    const b = indices[t + 1] * 3
    const c = indices[t + 2] * 3
    sum +=
      positions[a] * (positions[b + 1] * positions[c + 2] - positions[b + 2] * positions[c + 1]) -
      positions[a + 1] * (positions[b] * positions[c + 2] - positions[b + 2] * positions[c]) +
      positions[a + 2] * (positions[b] * positions[c + 1] - positions[b + 1] * positions[c])
  }
  return sum / 6
}
