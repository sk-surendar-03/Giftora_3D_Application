import * as THREE from 'three';
import type { MeshIssue, MeshStatus } from '../types/lithophane';

/*
 * STATUS MODEL
 *   VALID         watertight, manifold, consistent winding, positive volume, nothing meaningful found.
 *   WARNING       non-critical only (a few degenerate triangles, intentional multi-part lamps).
 *   NEEDS_REVIEW  defective but plausibly repairable (a single seam crack, a few non-manifold edges,
 *                 minor winding inconsistencies). Manufacturing only after manual engineering review.
 *   INVALID       severe (large open boundary, many non-manifold edges, inside-out or zero volume,
 *                 empty/NaN geometry, wrong scale). Never manufacturing-ready.
 *
 * THRESHOLDS come from the measured nine-archetype table (default 100 px photo, 90 x 120 mm lamp):
 *   cylinder / rotating  one seam crack (inner + outer face): 254 open edges, 234 mm = 1.95x model size
 *                        -> NEEDS_REVIEW (repairable by welding the seam)
 *   heart                904 open edges, 999 mm = 8.3x model size, open outline, no side walls -> INVALID
 *   moon                 453 open edges, 305 mm = 3.4x, AND negative volume (inside-out) -> INVALID
 *   four_sided / hexagonal 356 non-manifold edges along every full-height panel corner -> INVALID
 *   rectangle / curved / circular relief, caps and most bases: clean -> VALID
 *   rectangle / four_sided base: 3 separate pieces -> WARNING
 * Open edges are judged by boundary LENGTH relative to model size, because edge counts grow with
 * resolution (the same cylinder seam is 254 edges at 100 px and 1,524 at 600 px) while its length stays
 * about 1.95x model size.
 */
/** Open-boundary length up to this multiple of the largest model dimension is a repairable seam crack. */
export const REVIEW_MAX_OPEN_LENGTH_RATIO = 2.5;
/** Up to this many non-manifold edges is a local contact defect; more means systematic bad topology. */
export const REVIEW_MAX_NON_MANIFOLD_EDGES = 32;
/** Up to this many edges with conflicting face directions is a minor winding fault. */
export const REVIEW_MAX_WINDING_EDGES = 16;
/** Degenerate (zero-area) triangles up to this share of all triangles only warn; above it needs review. */
export const WARNING_MAX_DEGENERATE_RATIO = 0.02;
/** A lamp part outside this size range (mm, largest dimension) indicates a wrong scale or unit. */
export const MIN_PLAUSIBLE_SIZE_MM = 5;
export const MAX_PLAUSIBLE_SIZE_MM = 1000;

export interface MeshAnalysis {
  triangleCount: number;
  vertexCount: number;
  openEdgeCount: number;
  openEdgeLengthMm: number;
  nonManifoldEdgeCount: number;
  degenerateTriangleCount: number;
  inconsistentWindingEdgeCount: number;
  componentCount: number;
  signedVolumeMm3: number;
  largestDimensionMm: number;
  isWatertight: boolean;
  isValid: boolean;
  status: MeshStatus;
  issues: MeshIssue[];
}

const WELD_CELL_MM = 0.01;
const DEGENERATE_AREA_MM2 = 1e-6;
const EDGE_BASE = 67108864; // 2^26: welded vertex ids must stay below this

interface PassResult {
  open: number;
  openLengthMm: number;
  nonManifold: number;
  winding: number;
  components: number;
  degenerate: number;
}

function readTriangles(geometry: THREE.BufferGeometry) {
  const pos = geometry.getAttribute('position');
  if (!pos) return null;
  const positions = pos.array as ArrayLike<number>;
  const stride = (pos as THREE.BufferAttribute).itemSize || 3;
  const index = geometry.getIndex();
  const triCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);
  const idx = index ? (index.array as ArrayLike<number>) : null;
  return { positions, stride, idx, triCount, vertexCount: pos.count };
}

type Tri = NonNullable<ReturnType<typeof readTriangles>>;

/**
 * Welds vertices that fall in the same grid cell. `offset` shifts the grid by a fraction of a cell so
 * two coordinates that straddle a cell boundary in one grid land together in the other.
 */
function weldVertices(tri: Tri, offset: number) {
  const { positions, stride, vertexCount } = tri;
  const weld = new Int32Array(vertexCount);
  const rep = new Int32Array(vertexCount); // welded id -> first source vertex
  let tableSize = 1;
  while (tableSize < vertexCount * 2) tableSize <<= 1;
  const mask = tableSize - 1;
  const table = new Int32Array(tableSize).fill(-1);
  const qx = new Int32Array(vertexCount);
  const qy = new Int32Array(vertexCount);
  const qz = new Int32Array(vertexCount);
  const weldedOf = new Int32Array(vertexCount);
  let next = 0;

  for (let i = 0; i < vertexCount; i++) {
    const x = Math.floor(positions[i * stride] / WELD_CELL_MM + offset);
    const y = Math.floor(positions[i * stride + 1] / WELD_CELL_MM + offset);
    const z = Math.floor(positions[i * stride + 2] / WELD_CELL_MM + offset);
    qx[i] = x;
    qy[i] = y;
    qz[i] = z;
    let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & mask;
    for (;;) {
      const r = table[h];
      if (r === -1) {
        table[h] = i;
        weldedOf[i] = next;
        weld[i] = next;
        rep[next] = i;
        next++;
        break;
      }
      if (qx[r] === x && qy[r] === y && qz[r] === z) {
        weld[i] = weldedOf[r];
        break;
      }
      h = (h + 1) & mask;
    }
  }
  return { weld, rep, weldedCount: next };
}

function analysePass(tri: Tri, offset: number): PassResult {
  const { positions, stride, idx, triCount } = tri;
  const { weld, rep, weldedCount } = weldVertices(tri, offset);
  const vertexOf = (t: number, k: number) => (idx ? idx[t * 3 + k] : t * 3 + k);

  const keys = new Float64Array(triCount * 3);
  let keyCount = 0;
  let degenerate = 0;

  const parent = new Int32Array(weldedCount);
  for (let i = 0; i < weldedCount; i++) parent[i] = i;
  const find = (a: number): number => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]];
      a = parent[a];
    }
    return a;
  };
  const used = new Uint8Array(weldedCount);

  for (let t = 0; t < triCount; t++) {
    const i0 = vertexOf(t, 0);
    const i1 = vertexOf(t, 1);
    const i2 = vertexOf(t, 2);
    const a = weld[i0];
    const b = weld[i1];
    const c = weld[i2];

    const ax = positions[i0 * stride], ay = positions[i0 * stride + 1], az = positions[i0 * stride + 2];
    const ux = positions[i1 * stride] - ax, uy = positions[i1 * stride + 1] - ay, uz = positions[i1 * stride + 2] - az;
    const vx = positions[i2 * stride] - ax, vy = positions[i2 * stride + 1] - ay, vz = positions[i2 * stride + 2] - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const area = 0.5 * Math.sqrt(nx * nx + ny * ny + nz * nz);

    const collapsed = a === b || b === c || a === c;
    if (collapsed || area < DEGENERATE_AREA_MM2) {
      degenerate++;
      if (collapsed) continue;
    }

    used[a] = used[b] = used[c] = 1;
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
    const ra2 = find(a);
    const rc = find(c);
    if (ra2 !== rc) parent[rc] = ra2;

    // key = (min*2^26 + max) * 2 + direction bit
    keys[keyCount++] = (Math.min(a, b) * EDGE_BASE + Math.max(a, b)) * 2 + (a < b ? 0 : 1);
    keys[keyCount++] = (Math.min(b, c) * EDGE_BASE + Math.max(b, c)) * 2 + (b < c ? 0 : 1);
    keys[keyCount++] = (Math.min(c, a) * EDGE_BASE + Math.max(c, a)) * 2 + (c < a ? 0 : 1);
  }

  const sorted = keys.subarray(0, keyCount);
  sorted.sort();

  let open = 0;
  let openLengthMm = 0;
  let nonManifold = 0;
  let winding = 0;
  let i = 0;
  while (i < keyCount) {
    const edge = Math.floor(sorted[i] / 2);
    let forward = 0;
    let backward = 0;
    let j = i;
    while (j < keyCount && Math.floor(sorted[j] / 2) === edge) {
      if (sorted[j] % 2 === 0) forward++;
      else backward++;
      j++;
    }
    const count = j - i;
    if (count === 1) {
      open++;
      const lo = Math.floor(edge / EDGE_BASE);
      const hi = edge - lo * EDGE_BASE;
      const p = rep[lo] * stride;
      const q = rep[hi] * stride;
      openLengthMm += Math.hypot(
        positions[p] - positions[q],
        positions[p + 1] - positions[q + 1],
        positions[p + 2] - positions[q + 2]
      );
    } else if (count > 2) nonManifold++;
    else if (forward !== 1 || backward !== 1) winding++;
    i = j;
  }

  let components = 0;
  for (let v = 0; v < weldedCount; v++) {
    if (used[v] && find(v) === v) components++;
  }

  return { open, openLengthMm, nonManifold, winding, components, degenerate };
}

function volumeAndBounds(tri: Tri) {
  const { positions, stride, idx, triCount, vertexCount } = tri;
  let vol = 0;
  let finite = true;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let v = 0; v < vertexCount; v++) {
    for (let k = 0; k < 3; k++) {
      const value = positions[v * stride + k];
      if (!Number.isFinite(value)) {
        finite = false;
        continue;
      }
      if (value < min[k]) min[k] = value;
      if (value > max[k]) max[k] = value;
    }
  }
  if (finite) {
    for (let t = 0; t < triCount; t++) {
      const a = idx ? idx[t * 3] : t * 3;
      const b = idx ? idx[t * 3 + 1] : t * 3 + 1;
      const c = idx ? idx[t * 3 + 2] : t * 3 + 2;
      const ax = positions[a * stride], ay = positions[a * stride + 1], az = positions[a * stride + 2];
      const bx = positions[b * stride], by = positions[b * stride + 1], bz = positions[b * stride + 2];
      const cx = positions[c * stride], cy = positions[c * stride + 1], cz = positions[c * stride + 2];
      vol += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
    }
  }
  const largest = finite ? Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]) : 0;
  return { vol, finite, largest };
}

function emptyAnalysis(message: string, code: string, vertexCount = 0): MeshAnalysis {
  return {
    triangleCount: 0,
    vertexCount,
    openEdgeCount: 0,
    openEdgeLengthMm: 0,
    nonManifoldEdgeCount: 0,
    degenerateTriangleCount: 0,
    inconsistentWindingEdgeCount: 0,
    componentCount: 0,
    signedVolumeMm3: 0,
    largestDimensionMm: 0,
    isWatertight: false,
    isValid: false,
    status: 'INVALID',
    issues: [{ code, severity: 'error', message }],
  };
}

const STATUS_BY_SEVERITY: Record<MeshIssue['severity'], MeshStatus> = {
  error: 'INVALID',
  review: 'NEEDS_REVIEW',
  warning: 'WARNING',
};
const STATUS_RANK: MeshStatus[] = ['VALID', 'WARNING', 'NEEDS_REVIEW', 'INVALID'];

export function worstMeshStatus(statuses: MeshStatus[]): MeshStatus {
  let worst = 0;
  for (const s of statuses) worst = Math.max(worst, STATUS_RANK.indexOf(s));
  return STATUS_RANK[worst];
}

/**
 * Analyses the real triangle mesh: welds duplicated vertices, then counts open, non-manifold and
 * inconsistently wound edges, degenerate triangles, separate pieces and signed volume, and classifies
 * the result with the thresholds above.
 */
export function analyzeMesh(geometry: THREE.BufferGeometry | null | undefined): MeshAnalysis {
  const tri = geometry ? readTriangles(geometry) : null;
  if (!tri || tri.triCount === 0) {
    return emptyAnalysis('This part has no 3D shape to check.', 'empty', tri?.vertexCount ?? 0);
  }

  const { vol, finite, largest } = volumeAndBounds(tri);
  if (!finite) {
    return emptyAnalysis('The shape contains invalid (NaN or infinite) coordinates.', 'invalid_coordinates', tri.vertexCount);
  }

  let pass = analysePass(tri, 0);
  // A coordinate pair that straddles a grid cell boundary looks like a false hole. Real holes stay
  // open in a half-cell-shifted grid too, so keep whichever grid finds fewer problems.
  if (pass.open + pass.nonManifold + pass.winding > 0) {
    const shifted = analysePass(tri, 0.5);
    if (shifted.open + shifted.nonManifold + shifted.winding < pass.open + pass.nonManifold + pass.winding) {
      pass = shifted;
    }
  }

  const signedVolumeMm3 = Math.round(vol);
  const issues: MeshIssue[] = [];

  if (largest < MIN_PLAUSIBLE_SIZE_MM || largest > MAX_PLAUSIBLE_SIZE_MM) {
    issues.push({
      code: 'wrong_scale',
      severity: 'error',
      message: `The part is ${largest.toFixed(1)} mm across, which is outside the expected ${MIN_PLAUSIBLE_SIZE_MM}-${MAX_PLAUSIBLE_SIZE_MM} mm range, so the scale or units look wrong.`,
    });
  }

  if (pass.open > 0) {
    const ratio = largest > 0 ? pass.openLengthMm / largest : Infinity;
    const large = ratio > REVIEW_MAX_OPEN_LENGTH_RATIO;
    issues.push({
      code: 'open_edges',
      severity: large ? 'error' : 'review',
      message: large
        ? `Large open boundary (${pass.open.toLocaleString()} open edges, about ${Math.round(pass.openLengthMm)} mm long): the surface has major holes, so it is not a closed solid.`
        : `${pass.open.toLocaleString()} open edges (about ${Math.round(pass.openLengthMm)} mm long): a seam or gap that needs engineering repair before printing.`,
    });
  }
  if (pass.nonManifold > 0) {
    const many = pass.nonManifold > REVIEW_MAX_NON_MANIFOLD_EDGES;
    issues.push({
      code: 'non_manifold_edges',
      severity: many ? 'error' : 'review',
      message: `${pass.nonManifold.toLocaleString()} edge${pass.nonManifold === 1 ? ' is' : 's are'} shared by more than two faces${many ? ' (systematic bad topology)' : ''}, which slicers read as invalid geometry.`,
    });
  }
  if (pass.winding > 0) {
    const many = pass.winding > REVIEW_MAX_WINDING_EDGES;
    issues.push({
      code: 'inconsistent_winding',
      severity: many ? 'error' : 'review',
      message: `${pass.winding.toLocaleString()} edge${pass.winding === 1 ? ' has' : 's have'} faces pointing in conflicting directions.`,
    });
  }
  if (signedVolumeMm3 < 0) {
    issues.push({
      code: 'inside_out',
      severity: 'error',
      message: 'The shape is turned inside out (negative volume), so it would print incorrectly.',
    });
  } else if (signedVolumeMm3 === 0) {
    issues.push({ code: 'zero_volume', severity: 'error', message: 'The shape has no measurable volume.' });
  }
  if (pass.degenerate > 0) {
    const heavy = pass.degenerate / tri.triCount > WARNING_MAX_DEGENERATE_RATIO;
    issues.push({
      code: 'degenerate_triangles',
      severity: heavy ? 'review' : 'warning',
      message: `${pass.degenerate.toLocaleString()} zero-area triangle${pass.degenerate === 1 ? '' : 's'} found${heavy ? ' (a large share of the mesh)' : '; most slicers ignore these'}.`,
    });
  }
  if (pass.components > 1) {
    issues.push({
      code: 'multiple_components',
      severity: 'warning',
      message: `The part is made of ${pass.components.toLocaleString()} separate pieces.`,
    });
  }

  const status = worstMeshStatus(issues.map((i) => STATUS_BY_SEVERITY[i.severity]));

  return {
    triangleCount: tri.triCount,
    vertexCount: tri.vertexCount,
    openEdgeCount: pass.open,
    openEdgeLengthMm: Math.round(pass.openLengthMm * 10) / 10,
    nonManifoldEdgeCount: pass.nonManifold,
    degenerateTriangleCount: pass.degenerate,
    inconsistentWindingEdgeCount: pass.winding,
    componentCount: pass.components,
    signedVolumeMm3,
    largestDimensionMm: Math.round(largest * 10) / 10,
    isWatertight: pass.open === 0 && pass.nonManifold === 0 && pass.winding === 0,
    isValid: status === 'VALID' || status === 'WARNING',
    status,
    issues,
  };
}
