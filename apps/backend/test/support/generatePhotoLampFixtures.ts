// Generates the real manufacturing STLs (panel, base, cap) for all nine Photo Lamp archetypes with the
// frontend's actual generators and exporter, and records the BROWSER validator's verdict for each, so the
// backend test can compare the server's measurement against the client's.
//
// Run from the frontend folder (it needs the frontend's node_modules):
//   cd apps/customer-frontend
//   npx --no-install tsx ../backend/test/support/generatePhotoLampFixtures.ts [outDir]
// Default outDir: <os tmp>/photolamp-fixtures. Nothing in the project is modified.
import { mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as L from '../../../customer-frontend/src/features/photoLampStudio/geometry/lithophaneGeometry';
import { analyzeMesh } from '../../../customer-frontend/src/features/photoLampStudio/geometry/meshValidator';
import { exportGeometryToBinarySTL } from '../../../customer-frontend/src/features/photoLampStudio/geometry/stlExporter';

const outDir = process.argv[2] ?? path.join(os.tmpdir(), 'photolamp-fixtures');
mkdirSync(outDir, { recursive: true });

const ps: any = {
  modelHeightMm: 120, modelWidthMm: 90, modelDiameterMm: 90, minThicknessMm: 0.8, maxThicknessMm: 3.2,
  borderWidthMm: 3.0, frameThicknessMm: 4.0, curveAngleDeg: 110, samplingResolution: 'medium', seamPosition: 'auto', smoothingRadius: 1,
};
const bs: any = {
  enabled: true, type: 'printed', shape: 'circular', diameterMm: 96, heightMm: 24, cavityDiameterMm: 45, cavityDepthMm: 16,
  cableSlotWidthMm: 5, slotToleranceMm: 0.4, engravedText: 'Giftora 3D', engraveDepthMm: 0.8, separateLid: true, surfacePattern: 'smooth',
};
const pers: any = { theme: 'romantic', titleText: 'Forever', subtitleText: '', dateText: '', fontFamily: 'serif', textStyle: 'engraved', placement: 'base', decorativeIcon: 'heart' };

const W = 100;
const H = 133;
const map = new Float32Array(W * H);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const u = x / W, v = y / H;
    map[y * W + x] = Math.max(0, Math.min(1, 0.5 + 0.28 * Math.sin(u * 17) * Math.cos(v * 13) + 0.15 * Math.sin(u * 61 + v * 47)));
  }
}

// Same shape-to-generator switch as pages/PhotoLampCustomiser.jsx (default photo, 100 px wide).
function relief(shape: string) {
  switch (shape) {
    case 'cylinder': case 'rotating': return L.generateCylindricalLithophane(map, W, H, ps);
    case 'curved': return L.generateCurvedLithophane(map, W, H, ps);
    case 'four_sided': return L.generatePrismLithophane([map], 4, Math.min(90, W), Math.min(90, H), ps);
    case 'hexagonal': return L.generatePrismLithophane([map], 6, Math.min(90, W), Math.min(90, H), ps);
    case 'heart': return L.generateHeartLithophane(map, W, H, ps);
    case 'moon': return L.generateMoonLithophane(map, W, H, ps);
    case 'circular': return L.generateCircularLithophane(map, W, H, ps);
    default: return L.generateRectangularLithophane(map, W, H, ps);
  }
}

const SHAPES = ['cylinder', 'rectangle', 'four_sided', 'heart', 'curved', 'moon', 'hexagonal', 'circular', 'rotating'];
const manifest: Record<string, Record<string, any>> = {};

for (const shape of SHAPES) {
  const parts: Record<string, any> = {
    panel: relief(shape),
    base: L.generatePrintableLampBase(shape as any, bs, ps, pers),
    cap: L.generateLampFrame(shape as any, ps),
  };
  manifest[shape] = {};
  for (const [part, geometry] of Object.entries(parts)) {
    const stl = Buffer.from(exportGeometryToBinarySTL(geometry as any, `Giftora Photo Lamp - ${shape}`));
    writeFileSync(path.join(outDir, `${shape}_${part}.stl`), stl);
    const a = analyzeMesh(geometry as any);
    manifest[shape][part] = {
      clientStatus: a.status,
      triangleCount: a.triangleCount,
      openEdgeCount: a.openEdgeCount,
      nonManifoldEdgeCount: a.nonManifoldEdgeCount,
      inconsistentWindingEdgeCount: a.inconsistentWindingEdgeCount,
      signedVolumeMm3: a.signedVolumeMm3,
      sizeBytes: stl.length,
    };
  }
}

writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(`photo lamp fixtures written to ${outDir}`);
