// Boolean operations can leave a few zero-area triangles: three vertices on one straight line,
// where a cut crossed a row of the picture's grid. They print fine but they are not clean, so they
// are removed here without opening the surface.
//
// A zero-area triangle (p, m, q) has its middle vertex m on the long edge p-q. The triangle on the
// other side of p-q, (q, p, r), is split at m into (q, m, r) and (m, p, r). Together these cover the
// same area, the edges p-m and m-q are now used by the new triangles instead of the sliver, and the
// mesh stays closed with the same winding.

const MAX_PASSES = 8

interface Sliver {
  tri: number // start index of the triangle in `indices`
  p: number
  m: number
  q: number
}

function findSlivers(positions: Float32Array, indices: Uint32Array, maxAreaMm2: number, maxOffLineMm: number): Sliver[] {
  const out: Sliver[] = []
  for (let t = 0; t < indices.length; t += 3) {
    const v = [indices[t], indices[t + 1], indices[t + 2]]
    const a = v[0] * 3
    const b = v[1] * 3
    const c = v[2] * 3
    const ux = positions[b] - positions[a]
    const uy = positions[b + 1] - positions[a + 1]
    const uz = positions[b + 2] - positions[a + 2]
    const wx = positions[c] - positions[a]
    const wy = positions[c + 1] - positions[a + 1]
    const wz = positions[c + 2] - positions[a + 2]
    const area = 0.5 * Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx)
    if (area > maxAreaMm2) continue

    // Longest edge: the edge from corner k to corner k + 1.
    const len = (i: number, j: number) =>
      Math.hypot(
        positions[v[i] * 3] - positions[v[j] * 3],
        positions[v[i] * 3 + 1] - positions[v[j] * 3 + 1],
        positions[v[i] * 3 + 2] - positions[v[j] * 3 + 2]
      )
    const lens = [len(0, 1), len(1, 2), len(2, 0)]
    let k = 0
    if (lens[1] > lens[k]) k = 1
    if (lens[2] > lens[k]) k = 2
    if (lens[k] < 1e-9) continue // a point, nothing to split
    // The third vertex must sit on the long edge (distance from the line = 2 x area / length).
    if ((2 * area) / lens[k] > maxOffLineMm) continue
    out.push({ tri: t, p: v[k], q: v[(k + 1) % 3], m: v[(k + 2) % 3] })
  }
  return out
}

export function removeSlivers(
  positions: Float32Array,
  indices: Uint32Array,
  maxAreaMm2 = 5e-6,
  maxOffLineMm = 1e-3
): Uint32Array {
  const vertexCount = positions.length / 3
  const edgeKey = (a: number, b: number) => (a < b ? a * vertexCount + b : b * vertexCount + a)
  let current = indices

  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const slivers = findSlivers(positions, current, maxAreaMm2, maxOffLineMm)
    if (slivers.length === 0) break

    const byEdge = new Map<number, number>()
    const isSliver = new Set<number>()
    slivers.forEach((s, i) => {
      byEdge.set(edgeKey(s.p, s.q), i)
      isSliver.add(s.tri)
    })

    // The triangle on the other side of each sliver's long edge, and which corner starts that edge.
    const neighbour = new Int32Array(slivers.length).fill(-1)
    const neighbourCorner = new Int8Array(slivers.length)
    for (let t = 0; t < current.length; t += 3) {
      if (isSliver.has(t)) continue
      for (let k = 0; k < 3; k++) {
        const a = current[t + k]
        const b = current[t + ((k + 1) % 3)]
        const si = byEdge.get(edgeKey(a, b))
        if (si !== undefined && neighbour[si] < 0) {
          neighbour[si] = t
          neighbourCorner[si] = k
        }
      }
    }

    const removed = new Set<number>()
    const added: number[] = []
    let fixed = 0
    slivers.forEach((s, si) => {
      const n = neighbour[si]
      if (n < 0 || removed.has(n)) return // left for the next pass
      const k = neighbourCorner[si]
      const a = current[n + k]
      const b = current[n + ((k + 1) % 3)]
      const r = current[n + ((k + 2) % 3)]
      removed.add(s.tri)
      removed.add(n)
      added.push(a, s.m, r, s.m, b, r)
      fixed++
    })
    if (fixed === 0) break

    const next = new Uint32Array(current.length - removed.size * 3 + added.length)
    let o = 0
    for (let t = 0; t < current.length; t += 3) {
      if (removed.has(t)) continue
      next[o++] = current[t]
      next[o++] = current[t + 1]
      next[o++] = current[t + 2]
    }
    next.set(added, o)
    current = next
  }
  return current
}
