// Synthetic binary-STL builders for the photo-lamp mesh authority tests.

function toStl(tris) {
  const buffer = Buffer.alloc(84 + tris.length * 50)
  buffer.writeUInt32LE(tris.length, 80)
  for (let i = 0; i < tris.length; i += 1) {
    const tri = tris[i]
    for (let v = 0; v < 3; v += 1) {
      for (let axis = 0; axis < 3; axis += 1) buffer.writeFloatLE(tri[v][axis], 84 + i * 50 + 12 + v * 12 + axis * 4)
    }
  }
  return buffer
}

export function parseTris(buffer) {
  const count = buffer.readUInt32LE(80)
  const tris = []
  for (let i = 0; i < count; i += 1) {
    const tri = []
    for (let v = 0; v < 3; v += 1) {
      tri.push([0, 1, 2].map((axis) => buffer.readFloatLE(84 + i * 50 + 12 + v * 12 + axis * 4)))
    }
    tris.push(tri)
  }
  return tris
}

// Closed, outward-wound box subdivided into n x n quads per face (12 * n^2 triangles).
export function gridBoxTris({ n = 4, x = 60, y = 40, z = 10 } = {}) {
  const tris = []
  const quad = (p, u, v, flip) => {
    for (let i = 0; i < n; i += 1) {
      for (let j = 0; j < n; j += 1) {
        const a = [p[0] + (u[0] * i) / n + (v[0] * j) / n, p[1] + (u[1] * i) / n + (v[1] * j) / n, p[2] + (u[2] * i) / n + (v[2] * j) / n]
        const b = [a[0] + u[0] / n, a[1] + u[1] / n, a[2] + u[2] / n]
        const c = [b[0] + v[0] / n, b[1] + v[1] / n, b[2] + v[2] / n]
        const d = [a[0] + v[0] / n, a[1] + v[1] / n, a[2] + v[2] / n]
        if (flip) tris.push([a, c, b], [a, d, c])
        else tris.push([a, b, c], [a, c, d])
      }
    }
  }
  quad([0, 0, 0], [x, 0, 0], [0, y, 0], true)
  quad([0, 0, z], [x, 0, 0], [0, y, 0], false)
  quad([0, 0, 0], [x, 0, 0], [0, 0, z], false)
  quad([0, y, 0], [x, 0, 0], [0, 0, z], true)
  quad([0, 0, 0], [0, y, 0], [0, 0, z], true)
  quad([x, 0, 0], [0, y, 0], [0, 0, z], false)
  return tris
}

export const gridBoxStl = (opts = {}) => toStl(gridBoxTris(opts))

/** Same box with the first `drop` triangles removed from the END of the list (small holes). */
export function holedBoxStl({ n = 20, drop = 1, ...dims } = {}) {
  const tris = gridBoxTris({ n, ...dims })
  return toStl(tris.slice(0, tris.length - drop))
}

/** Closed box turned inside out (every triangle reversed): negative signed volume. */
export function insideOutBoxStl({ n = 4, ...dims } = {}) {
  return toStl(gridBoxTris({ n, ...dims }).map(([a, b, c]) => [a, c, b]))
}

/** Closed box plus `fins` extra triangles each sharing one existing edge (3 faces on that edge). */
export function nonManifoldBoxStl({ n = 20, fins = 40, ...dims } = {}) {
  const tris = gridBoxTris({ n, ...dims })
  const extra = []
  // edges along the bottom face y=0 plane: use consecutive grid points on the z=0,y=0 edge
  const { x = 60, z = 10 } = dims
  for (let i = 0; i < fins; i += 1) {
    const x0 = ((i % n) * x) / n
    const x1 = x0 + x / n
    extra.push([[x0, 0, 0], [x1, 0, 0], [x0, -5 - (i % 3), -3]])
  }
  void z
  return toStl([...tris, ...extra])
}

/** Closed box plus collapsed (zero-area) triangles; `share` is the fraction of the final triangle count. */
export function degenerateBoxStl({ n = 20, share = 0.05, ...dims } = {}) {
  const tris = gridBoxTris({ n, ...dims })
  const count = Math.ceil((tris.length * share) / (1 - share))
  const extra = Array.from({ length: count }, (_, i) => {
    const p = [5 + (i % 7), 5, 5]
    return [p, p, p]
  })
  return toStl([...tris, ...extra])
}

/**
 * Closed slab built from two n x n height grids plus four side walls, so the triangle count is
 * 4 n^2 + 8 n. n=496 -> 988,000+ triangles (about 49 MB); n=500 -> 1,004,000 (over the 1M limit).
 */
export function slabStl({ n = 496, size = 50, thickness = 5 } = {}) {
  const step = size / n
  const total = 4 * n * n + 8 * n
  const buffer = Buffer.alloc(84 + total * 50)
  buffer.writeUInt32LE(total, 80)
  let t = 0
  const put = (a, b, c) => {
    const base = 84 + t * 50 + 12
    const pts = [a, b, c]
    for (let v = 0; v < 3; v += 1) for (let k = 0; k < 3; k += 1) buffer.writeFloatLE(pts[v][k], base + v * 12 + k * 4)
    t += 1
  }
  const P = (i, j, z) => [i * step, j * step, z]
  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j < n; j += 1) {
      put(P(i, j, thickness), P(i + 1, j, thickness), P(i + 1, j + 1, thickness))
      put(P(i, j, thickness), P(i + 1, j + 1, thickness), P(i, j + 1, thickness))
      put(P(i, j, 0), P(i + 1, j + 1, 0), P(i + 1, j, 0))
      put(P(i, j, 0), P(i, j + 1, 0), P(i + 1, j + 1, 0))
    }
  }
  for (let i = 0; i < n; i += 1) {
    put(P(i, 0, 0), P(i + 1, 0, 0), P(i + 1, 0, thickness)); put(P(i, 0, 0), P(i + 1, 0, thickness), P(i, 0, thickness))
    put(P(i + 1, n, 0), P(i, n, 0), P(i, n, thickness)); put(P(i + 1, n, 0), P(i, n, thickness), P(i + 1, n, thickness))
    put(P(0, i + 1, 0), P(0, i, 0), P(0, i, thickness)); put(P(0, i + 1, 0), P(0, i, thickness), P(0, i + 1, thickness))
    put(P(n, i, 0), P(n, i + 1, 0), P(n, i + 1, thickness)); put(P(n, i, 0), P(n, i + 1, thickness), P(n, i, thickness))
  }
  return buffer
}
