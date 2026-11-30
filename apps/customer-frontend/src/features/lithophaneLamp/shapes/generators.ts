import type { GenerateFn, LampShapeId } from '../types'
import { generateArc } from './arc'
import { generate as generateBall } from './ball'
import { generate as generateBox } from './box'
import { generateCylinder } from './cylinder'
import { generateFlat } from './flat'
import { generateFrame } from './frame'
import { generate as generateHeart } from './heart'
import { generate as generateLampshade } from './lampshade'
import { generate as generateOrnament } from './ornament'
import { generate as generatePolygon } from './polygon'

// Shape builders register here as they are written. A shape without an entry is
// reported as NOT_IMPLEMENTED by the worker; placeholder geometry is never produced.
// Keep this in sync with `implemented` in registry.ts (a test enforces it).
export const GENERATORS: Partial<Record<LampShapeId, GenerateFn>> = {
  flat: generateFlat,
  frame: generateFrame,
  cylinder: generateCylinder,
  box: generateBox,
  arc: generateArc,
  polygon: generatePolygon,
  lampshade: generateLampshade,
  ball: generateBall,
  ornament: generateOrnament,
  heart: generateHeart,
}

export function getGenerator(id: LampShapeId): GenerateFn | undefined {
  return GENERATORS[id]
}
