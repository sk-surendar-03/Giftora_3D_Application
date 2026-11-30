import type { GenerateFn, ShapeDefinition } from '../types'
import { num } from './common'
import {
  baseParams,
  generatePrismLamp,
  lidParam,
  lightingParam,
  lithophaneParams,
  num_,
  photoFacesParam,
  rectanglePolygon,
} from './prismShell'

// Box lamp: four flat sides on a rectangular footprint (the front and back can be a different
// width from the two sides). The picture part is one closed shell with mitred corners, so the
// whole box prints as one solid. Optional base with a light and an optional lid.
export const definition: ShapeDefinition = {
  id: 'box',
  label: 'Box lamp',
  description: 'Four flat sides, each with its own picture.',
  implemented: true,
  params: [
    num_('widthMm', 'Front and back width', 'size', 'mm', 40, 300, 1, 90),
    num_('depthMm', 'Side width', 'size', 'mm', 40, 300, 1, 90),
    num_('heightMm', 'Height', 'size', 'mm', 40, 300, 1, 100),
    photoFacesParam(),
    lightingParam(),
    lidParam(),
    ...baseParams(),
    ...lithophaneParams(),
  ],
}

export const generate: GenerateFn = async (ctx) => {
  const warnings: string[] = []
  const outer = rectanglePolygon(num(ctx.params, 'widthMm'), num(ctx.params, 'depthMm'))
  return generatePrismLamp(ctx, 'box', outer, warnings)
}
