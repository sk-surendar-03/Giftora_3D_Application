import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore - plain JS module
import * as P from '../photoLampPreview.js';

// A tiny but valid-looking PNG data URL (the decision logic checks the type prefix and size only).
const PNG = 'data:image/png;base64,' + Buffer.from('fake-png-bytes').toString('base64');
const OTHER_PNG = 'data:image/png;base64,' + Buffer.from('another-frame').toString('base64');
const JPEG = 'data:image/jpeg;base64,' + Buffer.from('jpeg').toString('base64');

const baseDesign = () => ({
  shape: 'cylinder',
  photos: [{ id: 'slot-1', dataUrl: 'data:image/png;base64,' + 'A'.repeat(500), adjustments: { brightness: 0, contrast: 15 } }],
  activePhotoIndex: 0,
  printSettings: { modelHeightMm: 120, samplingResolution: 'standard' },
  baseSettings: { enabled: true, engravedText: '' },
  lightingSettings: { isOn: true, brightness: 85, colorPreset: 'warm' },
  personalization: { theme: 'romantic', titleText: 'Forever' },
});

test('signature is stable for an identical design', () => {
  assert.equal(P.previewDesignSignature(baseDesign()), P.previewDesignSignature(baseDesign()));
});

test('signature changes with shape, photo adjustments, photo content, lighting, print and base settings', () => {
  const sig = P.previewDesignSignature(baseDesign());
  const variants: Array<(d: any) => void> = [
    (d) => { d.shape = 'heart'; },
    (d) => { d.photos[0].adjustments.brightness = 20; },
    (d) => { d.photos[0].dataUrl = 'data:image/png;base64,' + 'B'.repeat(500); },
    (d) => { d.lightingSettings.brightness = 30; },
    (d) => { d.printSettings.modelHeightMm = 150; },
    (d) => { d.baseSettings.enabled = false; },
  ];
  for (const mutate of variants) {
    const d = baseDesign();
    mutate(d);
    assert.notEqual(P.previewDesignSignature(d), sig);
  }
});

test('signature copes with a design that has no photos', () => {
  assert.doesNotThrow(() => P.previewDesignSignature({ shape: 'cylinder', photos: [] }));
  assert.doesNotThrow(() => P.previewDesignSignature());
});

test('isUsablePreviewDataUrl accepts a PNG and rejects other types, empties and oversize', () => {
  assert.equal(P.isUsablePreviewDataUrl(PNG), true);
  assert.equal(P.isUsablePreviewDataUrl(JPEG), false);
  assert.equal(P.isUsablePreviewDataUrl(''), false);
  assert.equal(P.isUsablePreviewDataUrl(null), false);
  assert.equal(P.isUsablePreviewDataUrl('data:image/png;base64,'), false);
  const big = 'data:image/png;base64,' + 'A'.repeat(Math.ceil((P.PREVIEW_MAX_BYTES * 4) / 3) + 8);
  assert.equal(P.isUsablePreviewDataUrl(big), false);
});

test('a fresh manual snapshot for the current design is reused and capture is NOT called', async () => {
  let captureCalls = 0;
  const out = await P.resolvePreviewDataUrl({
    snapshot: PNG,
    snapshotSignature: 'sig-A',
    currentSignature: 'sig-A',
    capture: async () => { captureCalls++; return OTHER_PNG; },
  });
  assert.equal(out, PNG);
  assert.equal(captureCalls, 0);
});

test('no snapshot at all triggers an automatic capture', async () => {
  let captureCalls = 0;
  const out = await P.resolvePreviewDataUrl({
    snapshot: null,
    snapshotSignature: null,
    currentSignature: 'sig-A',
    capture: async () => { captureCalls++; return OTHER_PNG; },
  });
  assert.equal(out, OTHER_PNG);
  assert.equal(captureCalls, 1);
});

test('a stale snapshot is replaced by a fresh capture and never attached to a changed design', async () => {
  const out = await P.resolvePreviewDataUrl({
    snapshot: PNG,
    snapshotSignature: 'sig-OLD',
    currentSignature: 'sig-NEW',
    capture: async () => OTHER_PNG,
  });
  assert.equal(out, OTHER_PNG);

  const warnings: string[] = [];
  const failed = await P.resolvePreviewDataUrl({
    snapshot: PNG,
    snapshotSignature: 'sig-OLD',
    currentSignature: 'sig-NEW',
    capture: async () => null,
    onWarn: (m: string) => warnings.push(m),
  });
  assert.equal(failed, null, 'the stale snapshot must not be used when capture fails');
  assert.ok(warnings.length > 0);
});

test('capture returning null, throwing, wrong type or oversize all end with null (order continues)', async () => {
  const cases: Array<() => Promise<any>> = [
    async () => null,
    async () => { throw new Error('webgl lost'); },
    async () => JPEG,
    async () => 'data:image/png;base64,' + 'A'.repeat(Math.ceil((P.PREVIEW_MAX_BYTES * 4) / 3) + 8),
  ];
  for (const capture of cases) {
    const out = await P.resolvePreviewDataUrl({ snapshot: null, snapshotSignature: null, currentSignature: 'x', capture });
    assert.equal(out, null);
  }
  assert.equal(await P.resolvePreviewDataUrl({ currentSignature: 'x' }), null, 'no capture function');
});

test('a capture that never resolves is time-boxed', async () => {
  const started = Date.now();
  const out = await P.resolvePreviewDataUrl({
    snapshot: null,
    snapshotSignature: null,
    currentSignature: 'x',
    capture: () => new Promise(() => {}),
    timeoutMs: 60,
  });
  assert.equal(out, null);
  assert.ok(Date.now() - started < 1500);
});

test('uploadPreviewNonFatal uploads a usable preview to the given design id', async () => {
  const calls: any[] = [];
  const res = await P.uploadPreviewNonFatal({
    designId: 'design-123',
    capturePreview: async () => PNG,
    toBlob: (d: string) => ({ blob: d }),
    upload: async (id: string, blob: any) => { calls.push([id, blob]); },
  });
  assert.deepEqual(res, { uploaded: true, reason: null });
  assert.deepEqual(calls, [['design-123', { blob: PNG }]]);
});

test('uploadPreviewNonFatal never throws: no preview, unusable preview and upload failure are all non-fatal', async () => {
  const noop = async () => {};
  const none = await P.uploadPreviewNonFatal({ designId: 'd', capturePreview: async () => null, toBlob: () => ({}), upload: noop });
  assert.equal(none.uploaded, false);
  const unusable = await P.uploadPreviewNonFatal({ designId: 'd', capturePreview: async () => JPEG, toBlob: () => ({}), upload: noop });
  assert.deepEqual(unusable, { uploaded: false, reason: 'unusable' });
  const warnings: string[] = [];
  const failed = await P.uploadPreviewNonFatal({
    designId: 'd',
    capturePreview: async () => PNG,
    toBlob: () => ({}),
    upload: async () => { throw new Error('413 payload too large'); },
    onWarn: (m: string) => warnings.push(m),
  });
  assert.deepEqual(failed, { uploaded: false, reason: 'error' });
  assert.ok(warnings[0].includes('413'));
  const missing = await P.uploadPreviewNonFatal({ designId: 'd', toBlob: () => ({}), upload: noop });
  assert.equal(missing.uploaded, false);
});
