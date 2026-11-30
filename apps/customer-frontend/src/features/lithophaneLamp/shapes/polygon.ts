// Polygon lamp: Lithobox Creator's own polygon engine (lithobox/shapes/polygon; see lithoboxBuild.ts, ../LICENSE-AGPL and ../THIRD_PARTY.md).
import { generateLithobox } from './lithoboxBuild'

export const generate = generateLithobox({
  shapeId: 'polygon',
  names: { body: 'base', lid: 'lid', power: 'power', 'text-base': 'text', 'text-top': 'text' },
})
