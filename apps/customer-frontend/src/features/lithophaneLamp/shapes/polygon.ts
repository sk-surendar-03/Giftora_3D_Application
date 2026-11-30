import type { GenerateFn, ShapeDefinition } from '../types'
import { choice, num } from './common'
import {
  baseParams,
  generatePrismLamp,
  lidParam,
  lightingParam,
  lithophaneParams,
  num_,
  photoFacesParam,
  regularPolygon,
  sel_,
} from './prismShell'

// Polygon lamp: three, five, six or eight equal flat sides. The picture part is one closed shell
// with mitred corners; every side shows the photo (or only the front one). Optional base with a
// light and an optional lid.
export const definition: ShapeDefinition = {
  id: 'polygon',
  label: 'Polygon lamp',
  description: 'A lamp with three to eight flat sides, each with its own picture.',
  implemented: true,
  params: [
    sel_(
      'sides',
      'Number of sides',
      'shape',
      [
        ['3', '3 sides'],
        ['5', '5 sides'],
        ['6', '6 sides'],
        ['8', '8 sides'],
      ],
      '6'
    ),
    num_('faceWidthMm', 'Side width', 'size', 'mm', 30, 200, 1, 60, 'Width of each flat side'),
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
  const sides = Number(choice(ctx.params, 'sides'))
  if (![3, 5, 6, 8].includes(sides)) throw new Error('A polygon lamp has 3, 5, 6 or 8 sides.')
  const outer = regularPolygon(sides, num(ctx.params, 'faceWidthMm'))
  return generatePrismLamp(ctx, 'polygon', outer, warnings)
}
