// Cylinder lamp: Lithobox Creator's own cylinder engine (see lithoboxBuild.ts, ../LICENSE-AGPL and ../THIRD_PARTY.md).
import { generateLithobox } from './lithoboxBuild'

export { configureLithoboxWasm } from './lithoboxBuild'

export const generateCylinder = generateLithobox({
  shapeId: 'cylinder',
  names: { base: 'base', ring: 'lid' },
  order: ['litho-round', 'base', 'ring', 'litho-top'],
})
