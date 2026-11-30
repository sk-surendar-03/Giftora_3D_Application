// Plain-language description of a Lithophane lamp line (Photo Lamp or Lithophane Lamp Creator)
// for the cart, checkout and order screens. Pure: no React, so it can be unit-tested in node.

const TEMPLATE_NAMES = {
  cylinder: 'Cylindrical 360° Wrap',
  rectangle: 'Rectangular Light Box',
  prism_4: 'Four-Sided Pillar',
  heart: 'Heart-Shaped Lithophane',
  curved: 'Curved Portrait',
  moon: 'Moon Sphere Lithophane',
  lantern_6: 'Hexagonal Lantern',
  medallion: 'Circular Medallion',
  carousel_3: 'Rotating Carousel',
  lamp_flat: 'Flat Lithophane',
  lamp_frame: 'Photo Frame Lamp',
  lamp_cylinder: 'Cylinder Lamp',
  lamp_box: 'Box Lamp',
  lamp_arc: 'Arc Lamp',
  lamp_polygon: 'Polygon Lamp',
  lamp_lampshade: 'Lampshade',
  lamp_ball: 'Ball Lamp',
  lamp_ornament: 'Ornament',
  lamp_heart: 'Heart Lamp',
}

const LED_LABELS = {
  warm_white: 'Warm white LED',
  cool_white: 'Cool white LED',
  rgb_remote: 'RGB LED with remote',
  none: 'No LED',
}

const BASE_LABELS = {
  printed: 'Printed base',
  wooden: 'Wooden base',
  none: 'No base',
}

const mm = (n) => (Number.isFinite(Number(n)) && Number(n) > 0 ? String(Math.round(Number(n) * 10) / 10) : null)

export function lithophaneTemplateName(templateId) {
  if (TEMPLATE_NAMES[templateId]) return TEMPLATE_NAMES[templateId]
  const text = String(templateId || '').replace(/^lamp_/, '').replace(/[_-]+/g, ' ').trim()
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : 'Lithophane Lamp'
}

export function isLampCreatorDesign(templateId) {
  return typeof templateId === 'string' && templateId.startsWith('lamp_')
}

/** Rows of { label, value }; rows with nothing to show are left out. */
export function describeLithophane(templateId, config) {
  const cfg = config && typeof config === 'object' ? config : {}
  const dims = cfg.dimensions && typeof cfg.dimensions === 'object' ? cfg.dimensions : {}
  const lampParams = cfg.lamp?.params && typeof cfg.lamp.params === 'object' ? cfg.lamp.params : {}

  const diameter = mm(lampParams.diameterMm ?? dims.diameterMm)
  const width = mm(lampParams.widthMm ?? dims.widthMm)
  const height = mm(lampParams.heightMm ?? dims.heightMm)
  let size = null
  if (diameter && height) size = `Ø${diameter} × ${height} mm`
  else if (width && height) size = `${width} × ${height} mm`
  else if (diameter) size = `Ø${diameter} mm`

  const rows = [{ label: 'Shape', value: lithophaneTemplateName(templateId) }]
  if (size) rows.push({ label: 'Size', value: size })
  const base = BASE_LABELS[cfg.base?.type]
  if (base) rows.push({ label: 'Base', value: base })
  const led = LED_LABELS[cfg.lighting?.puckType]
  if (led) rows.push({ label: 'Light', value: led })
  return rows
}
