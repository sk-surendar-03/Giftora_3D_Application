// Cylinder lamp: Lithobox Creator's own cylinder engine (see lithoboxBuild.ts, ../LICENSE-AGPL and ../THIRD_PARTY.md).
import { generateLithobox } from './lithoboxBuild'

export { configureLithoboxWasm } from './lithoboxBuild'

export const generateCylinder = generateLithobox({
  shapeId: 'cylinder',
  names: { base: 'base', ring: 'lid', power: 'power', 'text-base': 'text', 'text-top': 'text' },
  order: ['litho-round', 'base', 'ring', 'litho-top'],
})
