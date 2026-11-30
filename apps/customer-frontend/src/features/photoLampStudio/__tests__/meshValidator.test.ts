import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  analyzeMesh,
  worstMeshStatus,
  REVIEW_MAX_NON_MANIFOLD_EDGES,
  REVIEW_MAX_OPEN_LENGTH_RATIO,
  WARNING_MAX_DEGENERATE_RATIO,
} from '../geometry/meshValidator';

// 10 mm cube made of 8 shared corners and 12 consistently wound triangles (outward normals).
const CUBE_POS = [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1].map((v) => v * 10);
const CUBE_IDX = [
  0, 2, 1, 0, 3, 2, // z = 0
  4, 5, 6, 4, 6, 7, // z = 1
  0, 1, 5, 0, 5, 4, // y = 0
  3, 7, 6, 3, 6, 2, // y = 1
  0, 4, 7, 0, 7, 3, // x = 0
  1, 2, 6, 1, 6, 5, // x = 1
];

function indexedMesh(positions: number[], indices: number[]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  return g;
}

test('closed cube is VALID with positive volume', () => {
  const r = analyzeMesh(indexedMesh(CUBE_POS, CUBE_IDX));
  assert.equal(r.openEdgeCount, 0);
  assert.equal(r.nonManifoldEdgeCount, 0);
  assert.equal(r.inconsistentWindingEdgeCount, 0);
  assert.equal(r.degenerateTriangleCount, 0);
  assert.equal(r.componentCount, 1);
  assert.equal(r.signedVolumeMm3, 1000);
  assert.equal(r.triangleCount, 12);
  assert.equal(r.isWatertight, true);
  assert.equal(r.isValid, true);
  assert.equal(r.status, 'VALID');
  assert.equal(r.issues.length, 0);
});

test('THREE.BoxGeometry (split vertices per face) is welded and VALID', () => {
  const r = analyzeMesh(new THREE.BoxGeometry(10, 10, 10));
  assert.equal(r.openEdgeCount, 0);
  assert.equal(r.status, 'VALID');
  assert.equal(r.signedVolumeMm3, 1000);
});

test('missing triangle on a small cube is a large open boundary: INVALID', () => {
  const r = analyzeMesh(indexedMesh(CUBE_POS, CUBE_IDX.slice(0, -3)));
  assert.ok(r.openEdgeCount >= 1, `openEdgeCount=${r.openEdgeCount}`);
  assert.ok(r.openEdgeLengthMm / r.largestDimensionMm > REVIEW_MAX_OPEN_LENGTH_RATIO);
  assert.equal(r.isWatertight, false);
  assert.equal(r.isValid, false);
  assert.equal(r.status, 'INVALID');
  assert.ok(r.issues.some((i) => i.code === 'open_edges' && i.severity === 'error'));
});

test('one missing triangle on a fine mesh is a small crack: NEEDS_REVIEW', () => {
  const sphere = new THREE.SphereGeometry(20, 64, 48);
  const idx = Array.from(sphere.getIndex()!.array as ArrayLike<number>);
  const hole = indexedMeshFromSphere(sphere, idx.slice(0, 300).concat(idx.slice(303)));
  const r = analyzeMesh(hole);
  assert.ok(r.openEdgeCount >= 1 && r.openEdgeCount <= 3, `open=${r.openEdgeCount}`);
  assert.equal(r.status, 'NEEDS_REVIEW');
  assert.equal(r.isValid, false);
  assert.ok(r.issues.some((i) => i.code === 'open_edges' && i.severity === 'review'));
});

function indexedMeshFromSphere(sphere: THREE.BufferGeometry, indices: number[]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', sphere.getAttribute('position'));
  g.setIndex(indices);
  return g;
}

test('inside-out mesh has negative volume and is INVALID', () => {
  const flipped: number[] = [];
  for (let i = 0; i < CUBE_IDX.length; i += 3) flipped.push(CUBE_IDX[i], CUBE_IDX[i + 2], CUBE_IDX[i + 1]);
  const r = analyzeMesh(indexedMesh(CUBE_POS, flipped));
  assert.ok(r.signedVolumeMm3 < 0);
  assert.equal(r.status, 'INVALID');
  assert.ok(r.issues.some((i) => i.code === 'inside_out' && i.severity === 'error'));
});

test('edge shared by three faces is counted non-manifold', () => {
  const pos = [0, 0, 0, 10, 0, 0, 0, 10, 0, 0, -10, 0, 0, 0, 10];
  const r = analyzeMesh(indexedMesh(pos, [0, 1, 2, 0, 3, 1, 0, 1, 4]));
  assert.ok(r.nonManifoldEdgeCount >= 1, `nonManifoldEdgeCount=${r.nonManifoldEdgeCount}`);
  assert.equal(r.status, 'INVALID');
});

test('a single stray face on a cube edge (1 non-manifold edge) is NEEDS_REVIEW', () => {
  const pos = [...CUBE_POS, 5, -0.5, -0.5];
  const r = analyzeMesh(indexedMesh(pos, [...CUBE_IDX, 0, 1, 8]));
  assert.equal(r.nonManifoldEdgeCount, 1);
  assert.ok(r.nonManifoldEdgeCount <= REVIEW_MAX_NON_MANIFOLD_EDGES);
  assert.equal(r.status, 'NEEDS_REVIEW');
});

test('many non-manifold edges are INVALID', () => {
  // Fine closed box; add a tiny spur face on 40 DISTINCT existing edges (each edge ends up in 3 faces).
  const box = new THREE.BoxGeometry(10, 10, 10, 20, 20, 20);
  const pos = Array.from(box.getAttribute('position').array as ArrayLike<number>);
  const idx = Array.from(box.getIndex()!.array as ArrayLike<number>);
  const spurs = REVIEW_MAX_NON_MANIFOLD_EDGES + 8;
  const original = idx.slice();
  for (let k = 0; k < spurs; k++) {
    const t = k * 37; // spread across the surface
    const a = original[t * 3];
    const b = original[t * 3 + 1];
    const mid = [0, 1, 2].map((c) => (pos[a * 3 + c] + pos[b * 3 + c]) / 2);
    const base = pos.length / 3;
    pos.push(mid[0] + 0.05, mid[1] + 0.05, mid[2] + 0.05);
    idx.push(a, b, base);
  }
  const r = analyzeMesh(indexedMesh(pos, idx));
  assert.ok(r.nonManifoldEdgeCount > REVIEW_MAX_NON_MANIFOLD_EDGES, `nonManifold=${r.nonManifoldEdgeCount}`);
  assert.equal(r.status, 'INVALID');
  assert.ok(r.issues.some((i) => i.code === 'non_manifold_edges' && i.severity === 'error'));
});

test('one flipped triangle is minor inconsistent winding: NEEDS_REVIEW', () => {
  const idx = CUBE_IDX.slice();
  [idx[3], idx[4]] = [idx[4], idx[3]];
  const r = analyzeMesh(indexedMesh(CUBE_POS, idx));
  assert.ok(r.inconsistentWindingEdgeCount >= 1, `winding=${r.inconsistentWindingEdgeCount}`);
  assert.equal(r.status, 'NEEDS_REVIEW');
});

test('a few degenerate triangles on a fine mesh only WARN', () => {
  const box = new THREE.BoxGeometry(10, 10, 10, 20, 20, 20);
  const idx = Array.from(box.getIndex()!.array as ArrayLike<number>).concat([0, 0, 1]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', box.getAttribute('position'));
  g.setIndex(idx);
  const r = analyzeMesh(g);
  assert.equal(r.degenerateTriangleCount, 1);
  assert.ok(r.degenerateTriangleCount / r.triangleCount <= WARNING_MAX_DEGENERATE_RATIO);
  assert.equal(r.openEdgeCount, 0);
  assert.equal(r.status, 'WARNING');
  assert.equal(r.isValid, true);
  assert.ok(r.issues.some((i) => i.code === 'degenerate_triangles' && i.severity === 'warning'));
});

test('a large share of degenerate triangles needs review', () => {
  const r = analyzeMesh(indexedMesh(CUBE_POS, [...CUBE_IDX, 0, 0, 1]));
  assert.equal(r.degenerateTriangleCount, 1);
  assert.ok(r.degenerateTriangleCount / r.triangleCount > WARNING_MAX_DEGENERATE_RATIO);
  assert.equal(r.status, 'NEEDS_REVIEW');
});

test('separate pieces are counted and only WARN', () => {
  const second = CUBE_POS.map((v, i) => (i % 3 === 0 ? v + 50 : v));
  const pos = [...CUBE_POS, ...second];
  const idx = [...CUBE_IDX, ...CUBE_IDX.map((i) => i + 8)];
  const r = analyzeMesh(indexedMesh(pos, idx));
  assert.equal(r.componentCount, 2);
  assert.equal(r.status, 'WARNING');
});

test('seam vertices duplicated within tolerance are welded (no false holes)', () => {
  const pos = CUBE_POS.slice();
  pos.push(pos[18] + 0.0004, pos[19] - 0.0003, pos[20]);
  const idx = CUBE_IDX.slice();
  for (let i = 0; i < idx.length; i++) if (idx[i] === 6 && i % 2 === 0) idx[i] = 8;
  const r = analyzeMesh(indexedMesh(pos, idx));
  assert.equal(r.openEdgeCount, 0);
  assert.equal(r.status, 'VALID');
});

test('empty geometry is INVALID', () => {
  const r = analyzeMesh(new THREE.BufferGeometry());
  assert.equal(r.status, 'INVALID');
  assert.equal(r.isWatertight, false);
  assert.equal(r.isValid, false);
});

test('NaN coordinates are INVALID', () => {
  const pos = CUBE_POS.slice();
  pos[4] = NaN;
  const r = analyzeMesh(indexedMesh(pos, CUBE_IDX));
  assert.equal(r.status, 'INVALID');
  assert.ok(r.issues.some((i) => i.code === 'invalid_coordinates'));
});

test('wrong scale (1 mm or 5 m) is INVALID', () => {
  const tiny = analyzeMesh(indexedMesh(CUBE_POS.map((v) => v * 0.1), CUBE_IDX));
  assert.equal(tiny.status, 'INVALID');
  assert.ok(tiny.issues.some((i) => i.code === 'wrong_scale'));
  const huge = analyzeMesh(indexedMesh(CUBE_POS.map((v) => v * 500), CUBE_IDX));
  assert.equal(huge.status, 'INVALID');
  assert.ok(huge.issues.some((i) => i.code === 'wrong_scale'));
});

test('worstMeshStatus orders VALID < WARNING < NEEDS_REVIEW < INVALID', () => {
  assert.equal(worstMeshStatus([]), 'VALID');
  assert.equal(worstMeshStatus(['VALID', 'WARNING']), 'WARNING');
  assert.equal(worstMeshStatus(['WARNING', 'NEEDS_REVIEW', 'VALID']), 'NEEDS_REVIEW');
  assert.equal(worstMeshStatus(['NEEDS_REVIEW', 'INVALID', 'VALID']), 'INVALID');
});

test('large mesh (about 240k triangles) validates quickly', () => {
  const g = new THREE.SphereGeometry(20, 400, 300);
  const t0 = performance.now();
  const r = analyzeMesh(g);
  const ms = performance.now() - t0;
  assert.ok(r.triangleCount > 200000);
  assert.equal(r.openEdgeCount, 0);
  assert.ok(r.status === 'VALID' || r.status === 'WARNING', r.status);
  assert.ok(ms < 5000, `took ${ms.toFixed(0)} ms`);
});
