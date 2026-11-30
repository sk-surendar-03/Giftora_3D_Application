import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LITHO_ABSORPTION_PER_MM,
  brightnessFromSample,
  previewTextureSize,
  thicknessFromBrightness,
  transmission,
  transmissionForBrightness,
} from '../lithophaneTransmission';

const MIN = 0.8;
const MAX = 3.2;

test('transmission is 1 at the thinnest plastic and falls with thickness (Beer-Lambert)', () => {
  assert.equal(transmission(MIN, MIN), 1);
  const thick = transmission(MAX, MIN);
  assert.ok(thick > 0 && thick < 0.2, `thick transmission ${thick}`);
  assert.ok(transmission(2.0, MIN) > transmission(3.0, MIN));
  assert.ok(Math.abs(transmission(MAX, MIN) - Math.exp(-LITHO_ABSORPTION_PER_MM * (MAX - MIN))) < 1e-12);
});

test('bright photo areas are thin and glow, dark areas are thick and stay dark', () => {
  assert.equal(thicknessFromBrightness(1, MIN, MAX), MIN);
  assert.equal(thicknessFromBrightness(0, MIN, MAX), MAX);
  assert.ok(transmissionForBrightness(0.9, MIN, MAX) > transmissionForBrightness(0.2, MIN, MAX));
});

test('preview brightness matches the printed relief direction, with and without invert tones', () => {
  // imageProcessor.ts: thicknessMap = invertTones ? norm : 1 - norm (0 = thinnest, 1 = thickest)
  for (const invert of [false, true]) {
    for (const norm of [0, 0.25, 0.5, 0.8, 1]) {
      const thicknessFraction = invert ? norm : 1 - norm;
      const brightness = brightnessFromSample(norm, invert);
      const previewThickness = thicknessFromBrightness(brightness, MIN, MAX);
      const printedThickness = MIN + thicknessFraction * (MAX - MIN);
      assert.ok(Math.abs(previewThickness - printedThickness) < 1e-9, `invert=${invert} norm=${norm}`);
    }
  }
});

test('preview texture size keeps the photo aspect and caps the long side at 1024', () => {
  assert.deepEqual(previewTextureSize(4000, 3000, {}), { width: 1024, height: 768 });
  assert.deepEqual(previewTextureSize(3000, 4000, {}), { width: 768, height: 1024 });
  assert.deepEqual(previewTextureSize(1000, 1000, {}), { width: 1024, height: 1024 });
});

test('preview texture size follows crop aspect and rotation like the thickness map', () => {
  assert.deepEqual(previewTextureSize(4000, 3000, { cropAspect: '1:1' }), { width: 1024, height: 1024 });
  assert.deepEqual(previewTextureSize(4000, 3000, { cropAspect: '9:16' }), { width: 576, height: 1024 });
  // 90 degree rotation swaps the source dimensions: a landscape photo becomes portrait
  assert.deepEqual(previewTextureSize(4000, 3000, { rotation: 90 }), { width: 768, height: 1024 });
  assert.deepEqual(previewTextureSize(4000, 3000, { cropAspect: '16:9' }), { width: 1024, height: 576 });
});

test('preview texture size never returns degenerate dimensions', () => {
  const size = previewTextureSize(0, 0, {});
  assert.ok(size.width >= 1 && size.height >= 1);
});
