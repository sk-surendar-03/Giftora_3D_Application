// Flat picture: Lithobox Creator's own panel engine (lithobox/shapes/panel; see lithoboxBuild.ts, ../LICENSE-AGPL and ../THIRD_PARTY.md).
import { generateLithobox } from './lithoboxBuild'

export const generateFlat = generateLithobox({
  shapeId: 'flat',
  // light box: base + hood; open stand: foot + holder; frame: frame + back (+ foot); the picture alone: the picture (and its loop)
  names: { base: 'base', foot: 'base', hood: 'lid', holder: 'holder', frame: 'frame', back: 'back', loop: 'loop', power: 'power', 'text-base': 'text', 'text-top': 'text' },
})
