import type { LampShapeId, ParamDef, ShapeDefinition } from '../types'
import { LAMP_SHAPE_IDS } from '../types'
import { cylinderParamDefs } from '../lithobox/paramMap'
import { definition as ballDefinition } from './ball'
import { definition as boxDefinition } from './box'
import { definition as heartDefinition } from './heart'
import { definition as lampshadeDefinition } from './lampshade'
import { definition as ornamentDefinition } from './ornament'
import { definition as polygonDefinition } from './polygon'

const num = (
  key: string,
  label: string,
  group: ParamDef['group'],
  unit: string,
  min: number,
  max: number,
  step: number,
  def: number,
  help?: string
): ParamDef => ({ kind: 'number', key, label, group, unit, min, max, step, default: def, help })

const sel = (
  key: string,
  label: string,
  group: ParamDef['group'],
  options: [string, string][],
  def: string,
  help?: string
): ParamDef => ({
  kind: 'select',
  key,
  label,
  group,
  options: options.map(([value, text]) => ({ value, label: text })),
  default: def,
  help,
})

const tog = (key: string, label: string, group: ParamDef['group'], def: boolean, help?: string): ParamDef => ({
  kind: 'toggle',
  key,
  label,
  group,
  default: def,
  help,
})

interface CommonOptions {
  walls?: boolean
  base?: boolean
  lid?: boolean
  opening?: boolean
}

// Parameters every lithophane shape shares; each shape opts into the structural ones.
function commonParams(opts: CommonOptions): ParamDef[] {
  const list: ParamDef[] = [
    num('minThicknessMm', 'Thinnest area', 'lithophane', 'mm', 0.3, 3, 0.1, 1.0, 'Brightest parts of the photo'),
    num('maxThicknessMm', 'Thickest area', 'lithophane', 'mm', 1.5, 8, 0.1, 3.2, 'Darkest parts of the photo'),
    num('marginMm', 'Picture border', 'lithophane', 'mm', 1, 10, 0.5, 2, 'Solid edge around the picture'),
    sel(
      'curve',
      'Brightness curve',
      'lithophane',
      [
        ['light', 'Matches the photo'],
        ['linear', 'Simple ramp'],
      ],
      'light'
    ),
    sel(
      'photoFit',
      'Photo fit',
      'lithophane',
      [
        ['cover', 'Fill the picture'],
        ['contain', 'Whole photo'],
      ],
      'cover'
    ),
    sel(
      'quality',
      'Detail',
      'lithophane',
      [
        ['preview', 'Quick preview'],
        ['draft', 'Draft'],
        ['normal', 'Normal'],
        ['fine', 'Fine'],
      ],
      'normal'
    ),
  ]
  if (opts.walls) list.push(num('wallThicknessMm', 'Wall thickness', 'size', 'mm', 1, 6, 0.2, 2))
  if (opts.base) {
    list.push(tog('baseEnabled', 'Base', 'base', true, 'Holds the LED and the cable'))
    list.push(num('baseHeightMm', 'Base height', 'base', 'mm', 6, 40, 1, 18))
  }
  if (opts.lid) {
    list.push(tog('lidEnabled', 'Lid', 'base', false))
    list.push(num('lidHeightMm', 'Lid height', 'base', 'mm', 3, 25, 1, 8))
  }
  if (opts.opening) {
    list.push(
      sel(
        'opening',
        'Opening',
        'opening',
        [
          ['none', 'None'],
          ['bottom', 'Bottom'],
          ['top', 'Top'],
          ['back', 'Back'],
        ],
        'bottom'
      )
    )
    list.push(
      sel(
        'closure',
        'Closure',
        'opening',
        [
          ['none', 'None'],
          ['lid', 'Lid'],
          ['plug', 'Plug'],
        ],
        'none'
      )
    )
  }
  return list
}

// Base for a lamp with a light: height, recess for a flat LED puck, groove the picture stands in,
// the cable hole and the channel under the base.
function lampBaseParams(grooveDefault: number): ParamDef[] {
  return [
    num('baseHeightMm', 'Base height', 'base', 'mm', 5, 60, 1, 10),
    num('lampDiameterMm', 'Light recess diameter', 'base', 'mm', 20, 200, 1, 64, 'Round recess for a flat LED puck'),
    num('lampSeatDepthMm', 'Light recess depth', 'base', 'mm', 0, 20, 0.5, 1),
    num('grooveDepthMm', 'Groove depth', 'base', 'mm', 1, 10, 0.5, grooveDefault, 'How deep the picture stands in the base'),
    num('baseRimMm', 'Base rim', 'base', 'mm', 2, 20, 1, 4, 'Solid edge of the base around the groove'),
    sel(
      'cableMode',
      'Cable hole',
      'base',
      [
        ['bottom', 'Through the bottom'],
        ['side', 'Out the side'],
        ['none', 'None'],
      ],
      'bottom'
    ),
    tog('cableChannel', 'Cable channel under the base', 'base', true),
  ]
}

const LIGHTING_OPTIONS: [string, string][] = [
  ['base', 'Base with a light'],
  ['plain', 'Picture only'],
]

const INLINE_DEFINITIONS: ShapeDefinition[] = [
  {
    id: 'flat',
    label: 'Flat lithophane',
    description: 'A single flat panel, ready to stand in a light box.',
    implemented: true,
    params: [
      num('widthMm', 'Width', 'size', 'mm', 40, 300, 1, 100),
      num('heightMm', 'Height', 'size', 'mm', 40, 300, 1, 130),
      tog('matchPhotoAspect', 'Match photo shape', 'size', true, 'Height follows the cropped photo'),
      sel(
        'mount',
        'Stand',
        'base',
        [
          ['plain', 'Panel only'],
          ['foot', 'Standing foot'],
        ],
        'plain'
      ),
      num('baseHeightMm', 'Foot height', 'base', 'mm', 5, 60, 1, 10),
      num('grooveDepthMm', 'Groove depth', 'base', 'mm', 1, 10, 0.5, 2.5),
      num('baseRimMm', 'Foot rim', 'base', 'mm', 2, 20, 1, 4),
      ...commonParams({}),
    ],
  },
  {
    id: 'frame',
    label: 'Photo frame',
    description: 'A lithophane panel in a standing frame with an LED groove.',
    implemented: true,
    params: [
      num('widthMm', 'Picture width', 'size', 'mm', 50, 300, 1, 100),
      num('heightMm', 'Picture height', 'size', 'mm', 50, 300, 1, 130),
      num('frameRimMm', 'Frame border', 'shape', 'mm', 5, 30, 1, 8),
      num('frameDepthMm', 'Frame depth', 'shape', 'mm', 15, 60, 1, 25),
      tog('ledGroove', 'LED strip groove', 'shape', true),
      tog('keyholes', 'Wall hanging keyholes', 'shape', true),
      tog('foot', 'Standing foot', 'shape', true),
      ...commonParams({}),
    ],
  },
  {
    id: 'cylinder',
    label: 'Cylinder lamp',
    description: 'The photo wraps around a round lamp.',
    implemented: true,
    // Lithobox's own parameter groups (ranges, defaults), under Giftora's names where it had them
    params: cylinderParamDefs(),

  },
  {
    id: 'arc',
    label: 'Arc lamp',
    description: 'A gently curved panel, like a page of a book.',
    implemented: true,
    params: [
      num('widthMm', 'Picture width', 'size', 'mm', 40, 300, 1, 150, 'Measured along the curve'),
      num('heightMm', 'Height', 'size', 'mm', 30, 300, 1, 100),
      num('outerRadiusMm', 'Curve radius', 'size', 'mm', 40, 1000, 1, 150),
      sel('lighting', 'Lighting', 'base', LIGHTING_OPTIONS, 'base'),
      ...lampBaseParams(2.5),
      ...commonParams({}),
    ],
  },
]

const ALL_DEFINITIONS: ShapeDefinition[] = [
  ...INLINE_DEFINITIONS,
  boxDefinition,
  polygonDefinition,
  lampshadeDefinition,
  ballDefinition,
  ornamentDefinition,
  heartDefinition,
]

// Always listed in the order of LAMP_SHAPE_IDS, whichever file a definition lives in.
export const SHAPE_DEFINITIONS: ShapeDefinition[] = LAMP_SHAPE_IDS.map((id) => {
  const def = ALL_DEFINITIONS.find((d) => d.id === id)
  if (!def) throw new Error(`Missing lamp shape definition: ${id}`)
  return def
})

const BY_ID = new Map<LampShapeId, ShapeDefinition>(SHAPE_DEFINITIONS.map((s) => [s.id, s]))

export function getShapeDefinition(id: LampShapeId): ShapeDefinition {
  const def = BY_ID.get(id)
  if (!def) throw new Error(`Unknown lamp shape: ${id}`)
  return def
}

export function isLampShapeId(value: unknown): value is LampShapeId {
  return typeof value === 'string' && (LAMP_SHAPE_IDS as readonly string[]).includes(value)
}
