// Authoritative server-side mesh check for uploaded binary STL files.
//
// This is a deliberate port of the browser validator
//   apps/customer-frontend/src/features/photoLampStudio/geometry/meshValidator.ts
// so the server reaches the same verdict as the customer's browser for the same
// mesh. The browser's report is only a claim; this analysis is what decides.
// test/photoLampMeshAuthority.test.js fails if the constants below drift from
// the browser's.
//
// Fail-closed contract: this function never returns a "skipped" result. An
// unreadable, truncated, empty, non-finite or oversized buffer, an analysis
// error, or a blown time budget all produce status INVALID.

// --- Thresholds (must equal the browser's meshValidator.ts) ------------------
/** Open-boundary length up to this multiple of the largest model dimension is a repairable seam crack. */
export const REVIEW_MAX_OPEN_LENGTH_RATIO = 2.5
/** Up to this many non-manifold edges is a local contact defect; more means systematic bad topology. */
export const REVIEW_MAX_NON_MANIFOLD_EDGES = 32
/** Up to this many edges with conflicting face directions is a minor winding fault. */
export const REVIEW_MAX_WINDING_EDGES = 16
/** Degenerate (zero-area) triangles up to this share of all triangles only warn; above it needs review. */
export const WARNING_MAX_DEGENERATE_RATIO = 0.02
/** A lamp part outside this size range (mm, largest dimension) indicates a wrong scale or unit. */
export const MIN_PLAUSIBLE_SIZE_MM = 5
export const MAX_PLAUSIBLE_SIZE_MM = 1000
/** Vertex welding grid cell (mm) and the zero-area threshold (mm^2). */
export const WELD_CELL_MM = 0.01
export const DEGENERATE_AREA_MM2 = 1e-6

// --- Server-only limits -------------------------------------------------------
/** Same ceiling as the upload validator (stlValidator.js MAX_TRIANGLES). Larger files are INVALID here, never skipped. */
export const MAX_ANALYSIS_TRIANGLES = 1_000_000
/** Analysis time budget; exceeding it fails closed as INVALID. */
export const DEFAULT_ANALYSIS_DEADLINE_MS = 30_000

const EDGE_BASE = 67_108_864 // 2^26: welded vertex ids must stay below this
const STATUS_RANK = ['VALID', 'WARNING', 'NEEDS_REVIEW', 'INVALID']
const STATUS_BY_SEVERITY = { error: 'INVALID', review: 'NEEDS_REVIEW', warning: 'WARNING' }

function worst(statuses) {
  let rank = 0
  for (const status of statuses) rank = Math.max(rank, STATUS_RANK.indexOf(status))
  return STATUS_RANK[rank]
}

function invalidResult(code, message, triangleCount = 0) {
  return {
    status: 'INVALID',
    triangleCount,
    vertexCount: 0,
    openEdgeCount: 0,
    openEdgeLengthMm: 0,
    nonManifoldEdgeCount: 0,
    degenerateTriangleCount: 0,
    inconsistentWindingEdgeCount: 0,
    orientationConflictEdgeCount: 0,
    componentCount: 0,
    signedVolumeMm3: 0,
    largestDimensionMm: 0,
    isWatertight: false,
    issues: [{ code, severity: 'error', message }],
  }
}

class DeadlineError extends Error {}

function weldVertices(positions, vertexCount, offset) {
  const weld = new Int32Array(vertexCount)
  const rep = new Int32Array(vertexCount) // welded id -> first source vertex
  let tableSize = 1
  while (tableSize < vertexCount * 2) tableSize <<= 1
  const mask = tableSize - 1
  const table = new Int32Array(tableSize).fill(-1)
  const qx = new Int32Array(vertexCount)
  const qy = new Int32Array(vertexCount)
  const qz = new Int32Array(vertexCount)
  const weldedOf = new Int32Array(vertexCount)
  let next = 0

  for (let i = 0; i < vertexCount; i += 1) {
    const x = Math.floor(positions[i * 3] / WELD_CELL_MM + offset)
    const y = Math.floor(positions[i * 3 + 1] / WELD_CELL_MM + offset)
    const z = Math.floor(positions[i * 3 + 2] / WELD_CELL_MM + offset)
    qx[i] = x
    qy[i] = y
    qz[i] = z
    let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & mask
    for (;;) {
      const r = table[h]
      if (r === -1) {
        table[h] = i
        weldedOf[i] = next
        weld[i] = next
        rep[next] = i
        next += 1
        break
      }
      if (qx[r] === x && qy[r] === y && qz[r] === z) {
        weld[i] = weldedOf[r]
        break
      }
      h = (h + 1) & mask
    }
  }
  return { weld, rep, weldedCount: next }
}

function analysePass(positions, triCount, offset) {
  const vertexCount = triCount * 3
  const { weld, rep, weldedCount } = weldVertices(positions, vertexCount, offset)

  const keys = new Float64Array(triCount * 3)
  let keyCount = 0
  let degenerate = 0

  const parent = new Int32Array(weldedCount)
  for (let i = 0; i < weldedCount; i += 1) parent[i] = i
  const find = (a) => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]]
      a = parent[a]
    }
    return a
  }
  const used = new Uint8Array(weldedCount)

  for (let t = 0; t < triCount; t += 1) {
    const i0 = t * 3
    const i1 = i0 + 1
    const i2 = i0 + 2
    const a = weld[i0]
    const b = weld[i1]
    const c = weld[i2]

    const ax = positions[i0 * 3]
    const ay = positions[i0 * 3 + 1]
    const az = positions[i0 * 3 + 2]
    const ux = positions[i1 * 3] - ax
    const uy = positions[i1 * 3 + 1] - ay
    const uz = positions[i1 * 3 + 2] - az
    const vx = positions[i2 * 3] - ax
    const vy = positions[i2 * 3 + 1] - ay
    const vz = positions[i2 * 3 + 2] - az
    const nx = uy * vz - uz * vy
    const ny = uz * vx - ux * vz
    const nz = ux * vy - uy * vx
    const area = 0.5 * Math.sqrt(nx * nx + ny * ny + nz * nz)

    const collapsed = a === b || b === c || a === c
    if (collapsed || area < DEGENERATE_AREA_MM2) {
      degenerate += 1
      if (collapsed) continue
    }

    used[a] = 1
    used[b] = 1
    used[c] = 1
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) parent[rb] = ra
    const ra2 = find(a)
    const rc = find(c)
    if (ra2 !== rc) parent[rc] = ra2

    // key = (min * 2^26 + max) * 2 + direction bit
    keys[keyCount++] = (Math.min(a, b) * EDGE_BASE + Math.max(a, b)) * 2 + (a < b ? 0 : 1)
    keys[keyCount++] = (Math.min(b, c) * EDGE_BASE + Math.max(b, c)) * 2 + (b < c ? 0 : 1)
    keys[keyCount++] = (Math.min(c, a) * EDGE_BASE + Math.max(c, a)) * 2 + (c < a ? 0 : 1)
  }

  const sorted = keys.subarray(0, keyCount)
  sorted.sort()

  let open = 0
  let openLengthMm = 0
  let nonManifold = 0
  let winding = 0
  let i = 0
  while (i < keyCount) {
    const edge = Math.floor(sorted[i] / 2)
    let forward = 0
    let backward = 0
    let j = i
    while (j < keyCount && Math.floor(sorted[j] / 2) === edge) {
      if (sorted[j] % 2 === 0) forward += 1
      else backward += 1
      j += 1
    }
    const count = j - i
    if (count === 1) {
      open += 1
      const lo = Math.floor(edge / EDGE_BASE)
      const hi = edge - lo * EDGE_BASE
      const p = rep[lo] * 3
      const q = rep[hi] * 3
      openLengthMm += Math.hypot(
        positions[p] - positions[q],
        positions[p + 1] - positions[q + 1],
        positions[p + 2] - positions[q + 2]
      )
    } else if (count > 2) nonManifold += 1
    else if (forward !== 1 || backward !== 1) winding += 1
    i = j
  }

  let components = 0
  for (let v = 0; v < weldedCount; v += 1) {
    if (used[v] && find(v) === v) components += 1
  }

  return { open, openLengthMm, nonManifold, winding, components, degenerate }
}

function volumeAndBounds(positions, triCount) {
  let vol = 0
  let finite = true
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  const vertexCount = triCount * 3
  for (let v = 0; v < vertexCount; v += 1) {
    for (let k = 0; k < 3; k += 1) {
      const value = positions[v * 3 + k]
      if (!Number.isFinite(value)) {
        finite = false
        continue
      }
      if (value < min[k]) min[k] = value
      if (value > max[k]) max[k] = value
    }
  }
  if (finite) {
    for (let t = 0; t < triCount; t += 1) {
      const o = t * 9
      const ax = positions[o], ay = positions[o + 1], az = positions[o + 2]
      const bx = positions[o + 3], by = positions[o + 4], bz = positions[o + 5]
      const cx = positions[o + 6], cy = positions[o + 7], cz = positions[o + 8]
      vol += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6
    }
  }
  const largest = finite ? Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]) : 0
  return { vol, finite, largest }
}

function classify(pass, triCount, vol, largest) {
  const signedVolumeMm3 = Math.round(vol)
  const issues = []

  if (largest < MIN_PLAUSIBLE_SIZE_MM || largest > MAX_PLAUSIBLE_SIZE_MM) {
    issues.push({
      code: 'wrong_scale',
      severity: 'error',
      message: `The part is ${largest.toFixed(1)} mm across, outside the expected ${MIN_PLAUSIBLE_SIZE_MM}-${MAX_PLAUSIBLE_SIZE_MM} mm range, so the scale or units look wrong.`,
    })
  }
  if (pass.open > 0) {
    const ratio = largest > 0 ? pass.openLengthMm / largest : Infinity
    const large = ratio > REVIEW_MAX_OPEN_LENGTH_RATIO
    issues.push({
      code: 'open_edges',
      severity: large ? 'error' : 'review',
      message: large
        ? `Large open boundary (${pass.open} open edges, about ${Math.round(pass.openLengthMm)} mm long): the surface has major holes.`
        : `${pass.open} open edges (about ${Math.round(pass.openLengthMm)} mm long): a seam or gap that needs engineering repair.`,
    })
  }
  if (pass.nonManifold > 0) {
    const many = pass.nonManifold > REVIEW_MAX_NON_MANIFOLD_EDGES
    issues.push({
      code: 'non_manifold_edges',
      severity: many ? 'error' : 'review',
      message: `${pass.nonManifold} edge(s) shared by more than two faces${many ? ' (systematic bad topology)' : ''}.`,
    })
  }
  if (pass.winding > 0) {
    const many = pass.winding > REVIEW_MAX_WINDING_EDGES
    issues.push({
      code: 'inconsistent_winding',
      severity: many ? 'error' : 'review',
      message: `${pass.winding} edge(s) with faces pointing in conflicting directions.`,
    })
  }
  if (signedVolumeMm3 < 0) {
    issues.push({ code: 'inside_out', severity: 'error', message: 'The shape is turned inside out (negative volume).' })
  } else if (signedVolumeMm3 === 0) {
    issues.push({ code: 'zero_volume', severity: 'error', message: 'The shape has no measurable volume.' })
  }
  if (pass.degenerate > 0) {
    const heavy = pass.degenerate / triCount > WARNING_MAX_DEGENERATE_RATIO
    issues.push({
      code: 'degenerate_triangles',
      severity: heavy ? 'review' : 'warning',
      message: `${pass.degenerate} zero-area triangle(s)${heavy ? ' (a large share of the mesh)' : ''}.`,
    })
  }
  if (pass.components > 1) {
    issues.push({ code: 'multiple_components', severity: 'warning', message: `The part is made of ${pass.components} separate pieces.` })
  }

  return { issues, signedVolumeMm3, status: worst(issues.map((issue) => STATUS_BY_SEVERITY[issue.severity])) }
}

function analyse(buffer, maxTriangles, deadlineMs) {
  const started = Date.now()
  const checkDeadline = () => {
    if (Date.now() - started > deadlineMs) throw new DeadlineError('analysis deadline exceeded')
  }

  if (!Buffer.isBuffer(buffer) || buffer.length < 84) {
    return invalidResult('not_binary_stl', 'The uploaded file is not a binary STL.')
  }
  const triCount = buffer.readUInt32LE(80)
  if (buffer.length !== 84 + 50 * triCount) {
    return invalidResult('size_mismatch', 'The STL size does not match its triangle count.', triCount)
  }
  if (triCount === 0) return invalidResult('empty', 'This part has no 3D shape to check.')
  if (triCount > maxTriangles) {
    return invalidResult('too_many_triangles', 'The STL has more triangles than can be checked.', triCount)
  }

  const positions = new Float32Array(triCount * 9)
  for (let t = 0; t < triCount; t += 1) {
    const base = 84 + t * 50 + 12 // skip the 12-byte normal
    const o = t * 9
    for (let k = 0; k < 9; k += 1) positions[o + k] = buffer.readFloatLE(base + k * 4)
  }
  checkDeadline()

  const { vol, finite, largest } = volumeAndBounds(positions, triCount)
  if (!finite) return invalidResult('invalid_coordinates', 'The shape contains invalid (NaN or infinite) coordinates.', triCount)

  let pass = analysePass(positions, triCount, 0)
  checkDeadline()
  // A coordinate pair straddling a grid-cell boundary looks like a false hole. Real holes stay open
  // in a half-cell-shifted grid too, so keep whichever grid finds fewer problems (same as the browser).
  if (pass.open + pass.nonManifold + pass.winding > 0) {
    const shifted = analysePass(positions, triCount, 0.5)
    if (shifted.open + shifted.nonManifold + shifted.winding < pass.open + pass.nonManifold + pass.winding) {
      pass = shifted
    }
    checkDeadline()
  }

  const { issues, signedVolumeMm3, status } = classify(pass, triCount, vol, largest)
  return {
    status,
    triangleCount: triCount,
    vertexCount: triCount * 3,
    openEdgeCount: pass.open,
    openEdgeLengthMm: Math.round(pass.openLengthMm * 10) / 10,
    nonManifoldEdgeCount: pass.nonManifold,
    degenerateTriangleCount: pass.degenerate,
    inconsistentWindingEdgeCount: pass.winding,
    orientationConflictEdgeCount: pass.winding, // legacy field name kept for stored reports / admin readers
    componentCount: pass.components,
    signedVolumeMm3,
    largestDimensionMm: Math.round(largest * 10) / 10,
    isWatertight: pass.open === 0 && pass.nonManifold === 0 && pass.winding === 0,
    issues,
  }
}

/**
 * Measures a binary STL and returns the same four-level status the browser uses
 * (VALID, WARNING, NEEDS_REVIEW, INVALID) plus the underlying counts.
 * Never throws and never skips: any failure yields INVALID.
 */
export function analyzeBinaryStlTopology(
  buffer,
  { maxTriangles = MAX_ANALYSIS_TRIANGLES, deadlineMs = DEFAULT_ANALYSIS_DEADLINE_MS } = {}
) {
  try {
    return analyse(buffer, maxTriangles, deadlineMs)
  } catch (err) {
    if (err instanceof DeadlineError) {
      return invalidResult('analysis_timeout', 'The mesh check took too long, so the part cannot be accepted as valid.')
    }
    return invalidResult('analysis_error', 'The mesh check could not be completed, so the part cannot be accepted as valid.')
  }
}
