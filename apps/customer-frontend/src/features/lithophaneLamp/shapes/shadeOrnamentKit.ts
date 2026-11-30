import type { ParamDef } from '../types'

// Parameter builders for the lampshade and ornament shapes. They mirror the ones in registry.ts
// (which are private to that file) so these two shapes can ship their own ShapeDefinition.

export const num = (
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

export const sel = (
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

export const tog = (key: string, label: string, group: ParamDef['group'], def: boolean, help?: string): ParamDef => ({
  kind: 'toggle',
  key,
  label,
  group,
  default: def,
  help,
})

// Thickness, border, curve, photo fit and detail: shared by every lithophane shape.
export function lithophaneParams(): ParamDef[] {
  return [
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
}

// Round base with a light recess, a groove for the shade's lower edge and a cable hole. The keys
// match `baseSettings()` in common.ts.
export function lampBaseParamDefs(grooveDefault: number, baseHeightDefault: number): ParamDef[] {
  return [
    num('baseHeightMm', 'Base height', 'base', 'mm', 5, 60, 1, baseHeightDefault),
    num('lampDiameterMm', 'Light recess diameter', 'base', 'mm', 20, 200, 1, 64, 'Round recess for a flat LED puck'),
    num('lampSeatDepthMm', 'Light recess depth', 'base', 'mm', 0, 20, 0.5, 1),
    num('grooveDepthMm', 'Groove depth', 'base', 'mm', 1, 10, 0.5, grooveDefault, 'How deep the shade stands in the base'),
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
