import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BACKEND_MAX_STL_BYTES,
  BACKEND_MAX_TRIANGLES,
  CLIENT_MAX_PANEL_STL_BYTES,
  CLIENT_MAX_TRIANGLES,
  PHOTO_MAX_DIMENSION,
  checkStlSize,
  fitWithin,
  mapUploadError,
  stlTriangleCount,
  validatePhotoDimensions,
  validatePhotoFileMeta,
} from '../photoLampRules.js';
import {
  ADJUSTMENT_KEYS,
  ALLOW_INVALID_MESH_WITH_ACK,
  EXTRA_PHOTO_PRICE_CENTS,
  INVALID_MESH_MESSAGE,
  buildCreateDesignInput,
  buildDesignConfig,
  buildMeshValidationPayload,
  buildSanitizedPhoto,
  computeUnitPriceCents,
  meshOrderPolicy,
  modelledPhotoCount,
  pickAdjustments,
  sanitizePrintSettingsForServer,
  signedVolumeCm3,
  templateIdForShape,
} from '../photoLampOrder.js';
import { getDefaultAdjustments, processImageForLithophane } from '../geometry/imageProcessor';
import {
  generateCircularLithophane,
  generateCurvedLithophane,
  generateCylindricalLithophane,
  generateHeartLithophane,
  generateMoonLithophane,
  generatePrismLithophane,
  generateRectangularLithophane,
} from '../geometry/lithophaneGeometry';
import { exportGeometryToBinarySTL } from '../geometry/stlExporter';
// Read-only parity checks against the real backend code.
import { priceForLithophane, LITHOPHANE_TEMPLATES } from '../../../../../backend/src/modules/lithophaneDesigner/lithophaneDesignOptions.js';
import { validateLithophaneDesignInput } from '../../../../../backend/src/modules/lithophaneDesigner/lithophaneDesignValidator.js';
import { computeSignedVolumeCm3 } from '../../../../../backend/src/modules/customizer/stlValidator.js';

const OLD_CLIENT_CAP_BYTES = 2.95 * 1024 * 1024;
const MIB = 1024 * 1024;

// --- A tiny canvas so processImageForLithophane runs in node --------------------------------
// Implements the affine maths drawImage needs (translate, rotate, scale), so flips, rotation,
// zoom and pan really move pixels. Everything else the processor does is real code.
function installFakeCanvas() {
  (globalThis as any).document = {
    createElement(tag: string) {
      if (tag !== 'canvas') throw new Error('fake document only makes canvases');
      const canvas: any = { width: 0, height: 0 };
      let data = new Uint8ClampedArray(0);
      let m = [1, 0, 0, 1, 0, 0];
      const stack: number[][] = [];
      const mul = (n: number[]) => {
        const [a, b, c, d, e, f] = m;
        const [A, B, C, D, E, F] = n;
        m = [a * A + c * B, b * A + d * B, a * C + c * D, b * C + d * D, a * E + c * F + e, b * E + d * F + f];
      };
      const ctx = {
        fillStyle: '',
        fillRect() {
          data = new Uint8ClampedArray(canvas.width * canvas.height * 4).fill(255);
        },
        save() {
          stack.push([...m]);
        },
        restore() {
          m = stack.pop() as number[];
        },
        translate: (x: number, y: number) => mul([1, 0, 0, 1, x, y]),
        rotate: (r: number) => mul([Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]),
        scale: (x: number, y: number) => mul([x, 0, 0, y, 0, 0]),
        drawImage(img: any, dx: number, dy: number, dw: number, dh: number) {
          const [a, b, c, d, e, f] = m;
          const det = a * d - b * c;
          for (let y = 0; y < canvas.height; y++) {
            for (let x = 0; x < canvas.width; x++) {
              const px = x + 0.5 - e;
              const py = y + 0.5 - f;
              const lx = (d * px - c * py) / det;
              const ly = (-b * px + a * py) / det;
              const u = (lx - dx) / dw;
              const v = (ly - dy) / dh;
              if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
              const sx = Math.floor(u * img.naturalWidth);
              const sy = Math.floor(v * img.naturalHeight);
              const si = (sy * img.naturalWidth + sx) * 4;
              const di = (y * canvas.width + x) * 4;
              data[di] = img.__pixels[si];
              data[di + 1] = img.__pixels[si + 1];
              data[di + 2] = img.__pixels[si + 2];
              data[di + 3] = 255;
            }
          }
        },
        getImageData: () => ({ data }),
        putImageData() {},
      };
      canvas.getContext = () => ctx;
      return canvas;
    },
  };
}

// Left-to-right gradient with a black block in the top-left corner, so flips/rotation are visible.
function makeImage(w = 600, h = 800): any {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let lum = Math.round((x / (w - 1)) * 200) + 20;
      if (x < w * 0.2 && y < h * 0.2) lum = 0;
      const i = (y * w + x) * 4;
      px[i] = px[i + 1] = px[i + 2] = lum;
      px[i + 3] = 255;
    }
  }
  return { naturalWidth: w, naturalHeight: h, __pixels: px };
}

const PRINT_SETTINGS = {
  modelHeightMm: 120,
  modelWidthMm: 90,
  modelDiameterMm: 90,
  minThicknessMm: 0.8,
  maxThicknessMm: 3.2,
  borderWidthMm: 3.0,
  frameThicknessMm: 4.0,
  curveAngleDeg: 110,
  samplingResolution: 'medium' as const,
  seamPosition: 'auto' as const,
  smoothingRadius: 1,
};

// Mirrors the geometry switch in pages/PhotoLampCustomiser.jsx (same generators, same arguments).
function buildPanel(shape: string, map: Float32Array, gridW: number, gridH: number) {
  switch (shape) {
    case 'cylinder':
    case 'rotating':
      return generateCylindricalLithophane(map, gridW, gridH, PRINT_SETTINGS);
    case 'curved':
      return generateCurvedLithophane(map, gridW, gridH, PRINT_SETTINGS);
    case 'four_sided':
    case 'hexagonal':
      return generatePrismLithophane([map], shape === 'four_sided' ? 4 : 6, Math.min(90, gridW), Math.min(90, gridH), PRINT_SETTINGS);
    case 'heart':
      return generateHeartLithophane(map, gridW, gridH, PRINT_SETTINGS);
    case 'moon':
      return generateMoonLithophane(map, gridW, gridH, PRINT_SETTINGS);
    case 'circular':
      return generateCircularLithophane(map, gridW, gridH, PRINT_SETTINGS);
    default:
      return generateRectangularLithophane(map, gridW, gridH, PRINT_SETTINGS);
  }
}

const ALL_SHAPES = ['cylinder', 'rectangle', 'four_sided', 'heart', 'curved', 'moon', 'hexagonal', 'circular', 'rotating'];

installFakeCanvas();

// --- Upload size ----------------------------------------------------------------------------

test('client STL cap lets all nine lamp shapes upload at every sampling resolution', () => {
  const rows: string[] = [];
  for (const sampleWidth of [100, 110, 115]) {
    const processed = processImageForLithophane(makeImage(), getDefaultAdjustments(), sampleWidth);
    for (const shape of ALL_SHAPES) {
      const geo = buildPanel(shape, processed.thicknessMap, processed.width, processed.height);
      const bytes = exportGeometryToBinarySTL(geo, `test ${shape}`).byteLength;
      rows.push(`${String(sampleWidth).padStart(3)}px ${shape.padEnd(10)} ${(bytes / MIB).toFixed(2)} MiB  ${stlTriangleCount(bytes)} tris`);
      assert.equal(checkStlSize(bytes), null, `${shape} @${sampleWidth}px (${(bytes / MIB).toFixed(2)} MiB) should be accepted`);
      if ((shape === 'four_sided' || shape === 'hexagonal') && sampleWidth === 100) {
        assert.ok(bytes > OLD_CLIENT_CAP_BYTES, `${shape} used to exceed the old 2.95 MiB cap (${(bytes / MIB).toFixed(2)} MiB)`);
      }
    }
  }
  console.log(rows.join('\n'));
});

test('client caps stay below the backend limits', () => {
  assert.ok(CLIENT_MAX_PANEL_STL_BYTES < BACKEND_MAX_STL_BYTES);
  assert.ok(CLIENT_MAX_TRIANGLES < BACKEND_MAX_TRIANGLES);
  assert.equal(BACKEND_MAX_STL_BYTES, 50 * MIB);
});

test('checkStlSize explains oversize and triangle-limit problems in plain words', () => {
  const tooBig = checkStlSize(CLIENT_MAX_PANEL_STL_BYTES + MIB, { label: 'lamp' });
  assert.match(String(tooBig), /lamp 3D file is .* MB, above our 30 MB upload limit/);
  const tooManyTriangles = checkStlSize(84 + 50 * (CLIENT_MAX_TRIANGLES + 10), { label: 'lamp', maxBytes: 200 * MIB });
  assert.match(String(tooManyTriangles), /triangles/);
  assert.equal(checkStlSize(10 * MIB), null);
});

// --- Error messages -------------------------------------------------------------------------

test('mapUploadError returns readable sentences and never raw JSON', () => {
  const http = (status: number, data?: unknown) => ({ response: { status, data } });
  assert.match(mapUploadError(http(413)), /too large/i);
  assert.match(mapUploadError(http(401)), /sign in/i);
  assert.match(mapUploadError(http(409)), /already saved/i);
  assert.match(mapUploadError(http(429)), /wait a minute/i);
  assert.match(mapUploadError(http(503)), /server had a problem/i);
  assert.equal(mapUploadError(http(400, { error: 'Invalid templateId "x".' })), 'Invalid templateId "x".');
  assert.match(mapUploadError({ code: 'ECONNABORTED', message: 'timeout of 0ms exceeded' }), /timed out/i);
  assert.match(mapUploadError({ code: 'ERR_NETWORK', message: 'Network Error' }), /Network problem/i);
  assert.equal(mapUploadError(new Error('Please select at least one photo before adding to cart.')), 'Please select at least one photo before adding to cart.');
  for (const err of [http(400, '{"error":{"code":"x"}}'), new Error('{"a":1}'), http(418, { error: { code: 'x' } }), new Error('Request failed with status code 418')]) {
    const text = mapUploadError(err);
    assert.ok(!/^[[{]/.test(text) && !text.includes('{"'), `no raw JSON: ${text}`);
  }
});

test('photo file, dimension and downscale rules', () => {
  assert.equal(validatePhotoFileMeta({ type: 'image/jpeg', size: 3 * MIB, name: 'a.jpg' }), null);
  assert.equal(validatePhotoFileMeta({ type: 'image/webp', size: 1, name: 'a.webp' }), null);
  assert.match(String(validatePhotoFileMeta({ type: 'image/gif', size: 1000, name: 'a.gif' })), /JPG, PNG or WebP/);
  assert.match(String(validatePhotoFileMeta({ type: 'image/png', size: 16 * MIB, name: 'a.png' })), /largest we accept/);
  assert.match(String(validatePhotoFileMeta({ type: 'image/png', size: 0, name: 'a.png' })), /empty/);
  assert.equal(validatePhotoDimensions(800, 600), null);
  assert.match(String(validatePhotoDimensions(150, 900)), /too small/);
  assert.deepEqual(fitWithin(3000, 2000), { width: 3000, height: 2000, scaled: false });
  const big = fitWithin(8000, 6000);
  assert.equal(big.scaled, true);
  assert.equal(Math.max(big.width, big.height), PHOTO_MAX_DIMENSION);
  assert.equal(Math.round((big.width / big.height) * 1000), Math.round((8000 / 6000) * 1000));
});

// --- Photo count and price ------------------------------------------------------------------

const baseProject = (photos: number) => ({
  photos: Array.from({ length: photos }, (_, i) => ({ id: `slot-${i + 1}` })),
  activePhotoIndex: 0,
});

test('only photos incorporated into the model are counted and charged', () => {
  assert.equal(modelledPhotoCount(baseProject(0)), 0);
  assert.equal(modelledPhotoCount(baseProject(1)), 1);
  assert.equal(modelledPhotoCount(baseProject(4)), 1, 'four uploaded slots, one modelled photo');
  assert.equal(modelledPhotoCount({ ...baseProject(4), activePhotoIndex: 3 }), 1);

  const args = {
    templateId: 'prism_4',
    solidVolumeCm3: 100,
    designConfig: buildDesignConfig({ printSettings: PRINT_SETTINGS, baseSettings: { enabled: true }, lightingSettings: { isOn: true, colorPreset: 'warm' } }),
    options: null,
  };
  const one = computeUnitPriceCents({ ...args, photoCount: modelledPhotoCount(baseProject(1)) });
  const fourUploads = computeUnitPriceCents({ ...args, photoCount: modelledPhotoCount(baseProject(4)) });
  assert.equal(one, fourUploads, 'unused uploaded photos are never charged');
  // The per-extra-photo price is kept for the day more photos are modelled.
  assert.equal(computeUnitPriceCents({ ...args, photoCount: 3 }) - one, 2 * EXTRA_PHOTO_PRICE_CENTS);
});

test('page estimate equals the backend price formula for every template and option', () => {
  const printSettings = PRINT_SETTINGS;
  let checked = 0;
  for (const tpl of LITHOPHANE_TEMPLATES) {
    for (const lightingSettings of [{ isOn: false }, { isOn: true, colorPreset: 'warm' }, { isOn: true, colorPreset: 'cool' }]) {
      for (const baseSettings of [{ enabled: true, engravedText: '' }, { enabled: false, engravedText: 'Hello' }]) {
        for (const titleText of ['', 'Alex & Maya']) {
          const designConfig = buildDesignConfig({ printSettings, baseSettings, lightingSettings, personalization: { titleText } });
          const server = priceForLithophane(tpl.id, 42.5, { ...designConfig, modelledPhotoCount: 1 }, null);
          const client = computeUnitPriceCents({ templateId: tpl.id, solidVolumeCm3: 42.5, designConfig, options: null, photoCount: 1 });
          assert.equal(client, server, `${tpl.id} ${JSON.stringify({ lightingSettings, baseSettings, titleText })}`);
          checked += 1;
        }
      }
    }
  }
  // With admin-configured pricing options the same numbers must still match.
  const config: any = {
    templates: Object.fromEntries(LITHOPHANE_TEMPLATES.map((t) => [t.id, { basePriceCents: 11111 }])),
    pricePerCm3Cents: 77,
    addOns: { ledPuckWarmWhiteCents: 1234, ledPuckCoolWhiteCents: 2345, ledPuckRgbRemoteCents: 3456, woodenBaseSurchargeCents: 4567, baseEngravingSurchargeCents: 5678, premiumGiftBoxCents: 6789, extraPhotoCents: 999 },
  };
  const options = {
    templates: LITHOPHANE_TEMPLATES.map((t) => ({ id: t.id, basePriceCents: 11111 })),
    pricing: { pricePerCm3Cents: 77, addOns: config.addOns },
  };
  const designConfig = buildDesignConfig({ printSettings, baseSettings: { enabled: true }, lightingSettings: { isOn: true, colorPreset: 'cool' }, personalization: { titleText: 'X' } });
  assert.equal(
    computeUnitPriceCents({ templateId: 'moon', solidVolumeCm3: 60, designConfig, options, photoCount: 1 }),
    priceForLithophane('moon', 60, { ...designConfig, modelledPhotoCount: 1 }, config)
  );
  // Several modelled photos: both sides charge (n - 1) extra photos at the configured price.
  for (const n of [2, 3, 4]) {
    assert.equal(
      computeUnitPriceCents({ templateId: 'prism_4', solidVolumeCm3: 60, designConfig, options, photoCount: n }),
      priceForLithophane('prism_4', 60, { ...designConfig, modelledPhotoCount: n }, config),
      `photoCount ${n}`
    );
    assert.equal(
      computeUnitPriceCents({ templateId: 'prism_4', solidVolumeCm3: 60, designConfig, options: null, photoCount: n }),
      priceForLithophane('prism_4', 60, { ...designConfig, modelledPhotoCount: n }, null),
      `photoCount ${n} (default prices)`
    );
  }
  assert.ok(checked >= 100);
});

test('shape ids map to backend template ids', () => {
  const backendIds = new Set(LITHOPHANE_TEMPLATES.map((t: any) => t.id));
  for (const shape of ALL_SHAPES) assert.ok(backendIds.has(templateIdForShape(shape)), shape);
});

test('signedVolumeCm3 matches the volume the server measures from the exported STL', () => {
  const processed = processImageForLithophane(makeImage(), getDefaultAdjustments(), 100);
  for (const shape of ['rectangle', 'cylinder', 'circular']) {
    const geo = buildPanel(shape, processed.thicknessMap, processed.width, processed.height);
    const stl = Buffer.from(exportGeometryToBinarySTL(geo, 'volume'));
    const server = computeSignedVolumeCm3(stl);
    const client = signedVolumeCm3(geo);
    assert.ok(server > 1, `${shape} measurable`);
    assert.ok(Math.abs(server - client) / server < 1e-6, `${shape}: server ${server} vs client ${client}`);
  }
});

// --- Adjustments ----------------------------------------------------------------------------

const USER_ADJUSTMENTS = {
  brightness: 25,
  contrast: -10,
  gamma: 1.4,
  sharpness: 55,
  grayscale: true,
  invertTones: true,
  denoise: true,
  rotation: 90,
  flipH: true,
  flipV: false,
  cropAspect: '4:3',
  zoom: 1.5,
  panX: 12,
  panY: -8,
};

test('every real adjustment key reaches the payload and the server persists it', () => {
  assert.deepEqual([...ADJUSTMENT_KEYS].sort(), Object.keys(getDefaultAdjustments()).sort());
  const photo = { width: 1200, height: 1600, aspectRatio: 0.75, adjustments: USER_ADJUSTMENTS };
  const sanitized = buildSanitizedPhoto(photo, 0, { photoKey: 'photo-lamp-photos/u1/abc.jpg', sha256: 'a'.repeat(64) });
  assert.deepEqual(sanitized.adjustments, USER_ADJUSTMENTS);

  const input = buildCreateDesignInput({
    title: 'Test lamp',
    templateId: 'cylinder',
    shape: 'cylinder',
    photos: [sanitized],
    designConfig: buildDesignConfig({ printSettings: PRINT_SETTINGS, baseSettings: { enabled: true }, lightingSettings: { isOn: true, colorPreset: 'warm' } }),
    printSettings: sanitizePrintSettingsForServer(PRINT_SETTINGS),
    photoCount: 1,
    uploadedPhotoCount: 3,
  });
  assert.equal(input.photoCount, 1);
  assert.equal(input.uploadedPhotoCount, 3);

  const stored = validateLithophaneDesignInput(input, { userId: 'u1' });
  assert.deepEqual(stored.photoKeys[0].adjustments, USER_ADJUSTMENTS);
  assert.equal(stored.photoKeys[0].modelled, true);
  assert.equal(stored.designConfig.modelledPhotoCount, 1);
  assert.equal(stored.designConfig.print.samplingResolution, 'medium');
});

test('out-of-range adjustments and print settings are corrected, not rejected by the server', () => {
  const wild = pickAdjustments({ ...USER_ADJUSTMENTS, brightness: 900, gamma: 9, zoom: 7, rotation: 45, cropAspect: 'nope', panX: -400 });
  assert.equal(wild.brightness, 100);
  assert.equal(wild.gamma, 2.5);
  assert.equal(wild.zoom, 3);
  assert.equal(wild.rotation, 0);
  assert.equal(wild.cropAspect, 'free');
  assert.equal(wild.panX, -100);
  const ps = sanitizePrintSettingsForServer({ ...PRINT_SETTINGS, smoothingRadius: 5, seamPosition: 'corner', curveAngleDeg: 10 });
  assert.equal(ps.smoothingRadius, 3);
  assert.equal(ps.seamPosition, 'auto');
  assert.equal(ps.curveAngleDeg, 30);
  const input = buildCreateDesignInput({
    title: 't',
    templateId: 'curved',
    shape: 'curved',
    photos: [buildSanitizedPhoto({ adjustments: wild, width: 600, height: 800 }, 0, { photoKey: 'photo-lamp-photos/u1/x.jpg' })],
    designConfig: buildDesignConfig({ printSettings: PRINT_SETTINGS }),
    printSettings: ps,
  });
  assert.doesNotThrow(() => validateLithophaneDesignInput(input, { userId: 'u1' }));
});

test('design hash changes with resolution and with photo adjustments', () => {
  const hashFor = (printSettings: any, adjustments: any) =>
    validateLithophaneDesignInput(
      buildCreateDesignInput({
        title: 't',
        templateId: 'cylinder',
        shape: 'cylinder',
        photos: [buildSanitizedPhoto({ adjustments, width: 600, height: 800 }, 0, { photoKey: 'photo-lamp-photos/u1/x.jpg', sha256: 'b'.repeat(64) })],
        designConfig: buildDesignConfig({ printSettings: PRINT_SETTINGS }),
        printSettings: sanitizePrintSettingsForServer(printSettings),
      }),
      { userId: 'u1' }
    ).paramsHash;
  const base = hashFor(PRINT_SETTINGS, getDefaultAdjustments());
  assert.equal(base, hashFor(PRINT_SETTINGS, getDefaultAdjustments()), 'stable');
  assert.notEqual(base, hashFor({ ...PRINT_SETTINGS, samplingResolution: 'ultra' }, getDefaultAdjustments()));
  assert.notEqual(base, hashFor(PRINT_SETTINGS, { ...getDefaultAdjustments(), contrast: 40 }));
});

test('changing adjustments changes the thickness map and the generated mesh', () => {
  const img = makeImage();
  const process = (patch: object) => processImageForLithophane(img, { ...getDefaultAdjustments(), ...patch }, 100);
  const baseline = process({});
  const meshVolume = (p: ReturnType<typeof process>) => signedVolumeCm3(generateRectangularLithophane(p.thicknessMap, p.width, p.height, PRINT_SETTINGS));
  const diff = (a: Float32Array, b: Float32Array) => {
    let max = 0;
    for (let i = 0; i < Math.min(a.length, b.length); i++) max = Math.max(max, Math.abs(a[i] - b[i]));
    return a.length === b.length ? max : 1;
  };
  const cases: Record<string, object> = {
    brightness: { brightness: 40 },
    contrast: { contrast: 60 },
    gamma: { gamma: 1.8 },
    invertTones: { invertTones: true },
    flipH: { flipH: true },
    flipV: { flipV: true },
    rotation: { rotation: 90 },
    zoom: { zoom: 2 },
    pan: { panX: 40 },
    cropAspect: { cropAspect: '1:1' },
  };
  for (const [name, patch] of Object.entries(cases)) {
    const changed = process(patch);
    assert.ok(diff(baseline.thicknessMap, changed.thicknessMap) > 0.02, `${name} should change the thickness map`);
  }
  // brightness and inversion change the physical wall volume of the printed model, not just a picture
  assert.notEqual(meshVolume(baseline).toFixed(3), meshVolume(process({ brightness: 40 })).toFixed(3));
  assert.notEqual(meshVolume(baseline).toFixed(3), meshVolume(process({ invertTones: true })).toFixed(3));
});

// --- Mesh validation ------------------------------------------------------------------------

test('mesh status becomes a server-safe payload with manual-review flags, and orders are gated honestly', () => {
  const issue = { code: 'open_edges', severity: 'error', message: '12 open edges' };
  const report = (status: string) => ({ status, openEdgeCount: 12, nonManifoldEdgeCount: 0, degenerateTriangleCount: 3, triangleCount: 5000, issues: [issue] });

  const valid = buildMeshValidationPayload(report('VALID'))!;
  assert.deepEqual([valid.status, valid.requiresManualReview], ['VALID', false]);
  const warning = buildMeshValidationPayload(report('WARNING'))!;
  assert.deepEqual([warning.status, warning.requiresManualReview], ['WARNING', false]);
  const review = buildMeshValidationPayload(report('NEEDS_REVIEW'))!;
  assert.deepEqual([review.status, review.requiresManualReview], ['NEEDS_REVIEW', true]);
  const invalid = buildMeshValidationPayload(report('INVALID'))!;
  assert.deepEqual([invalid.status, invalid.requiresManualReview], ['INVALID', true]);
  assert.deepEqual(invalid.issues, [issue]);
  assert.equal(buildMeshValidationPayload(report('invalid'))!.status, 'INVALID', 'older lower-case status is understood');
  assert.equal(buildMeshValidationPayload(report('warnings'))!.status, 'WARNING');
  assert.equal(buildMeshValidationPayload({ status: 'pending' }), undefined, 'no real check => nothing claimed');
  assert.equal(buildMeshValidationPayload(undefined), undefined);

  // The backend accepts every payload we build.
  for (const status of ['VALID', 'WARNING', 'NEEDS_REVIEW', 'INVALID']) {
    const input = buildCreateDesignInput({
      title: 't',
      templateId: 'heart',
      shape: 'heart',
      photos: [buildSanitizedPhoto({ adjustments: getDefaultAdjustments(), width: 600, height: 800 }, 0, { photoKey: 'photo-lamp-photos/u1/x.jpg' })],
      designConfig: buildDesignConfig({ printSettings: PRINT_SETTINGS }),
      printSettings: sanitizePrintSettingsForServer(PRINT_SETTINGS),
      meshValidation: buildMeshValidationPayload(report(status)),
    });
    assert.equal(input.requiresManualReview, status === 'NEEDS_REVIEW' || status === 'INVALID');
    const stored = validateLithophaneDesignInput(input, { userId: 'u1' });
    assert.equal(stored.meshValidation?.status, status);
    assert.equal(stored.meshValidation?.openEdgeCount, 12);
    assert.equal(stored.meshValidation?.requiresManualReview, status === 'NEEDS_REVIEW' || status === 'INVALID');
    assert.equal(stored.meshValidation?.issues?.length, 1);
  }

  assert.equal(meshOrderPolicy(report('VALID')).notice, null);
  assert.equal(meshOrderPolicy(report('WARNING')).requiresAcknowledgement, false);
  const policyReview = meshOrderPolicy(report('NEEDS_REVIEW'));
  assert.ok(policyReview.requiresManualReview && policyReview.notice && !policyReview.requiresAcknowledgement && !policyReview.blocked);
  const policyInvalid = meshOrderPolicy(report('INVALID'));
  // Default policy: INVALID is blocked before any upload (the backend refuses it too).
  assert.equal(ALLOW_INVALID_MESH_WITH_ACK, false);
  assert.ok(policyInvalid.blocked && !policyInvalid.requiresAcknowledgement);
  assert.equal(policyInvalid.notice, INVALID_MESH_MESSAGE);
  assert.match(String(policyInvalid.notice), /cannot be ordered yet/);
  assert.ok(!/production[- ]ready/i.test(String(policyInvalid.notice)));
});
