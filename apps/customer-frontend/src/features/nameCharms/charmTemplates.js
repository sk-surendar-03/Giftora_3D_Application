// What the Initial & Name Charms page needs to know about each charm template.
// Kept here, not in the shared engine catalog, so the Name Keychain page and its
// template list are never affected.

export const CHARM_TEMPLATES = {
  'initial-disc': { id: 'initial-disc', name: 'Initial + name charm', supportsKeyring: false, supportsSubtitle: false, styles: [] },
  'circle-name': { id: 'circle-name', name: 'Circle name charm', supportsKeyring: false, supportsSubtitle: false, styles: [] },
  'initial-centre': { id: 'initial-centre', name: 'Initial at the centre', supportsKeyring: false, supportsSubtitle: false, styles: [] },
  'heart-name': { id: 'heart-name', name: 'Couple heart', supportsKeyring: false, supportsSubtitle: false, styles: [] },
  spinner: { id: 'spinner', name: 'Spinner', supportsKeyring: false, supportsSubtitle: false, styles: [] },
  'licence-plate': { id: 'licence-plate', name: 'Licence plate', supportsKeyring: false, supportsSubtitle: false, styles: [] },
}

/** Mirrors the server's discDiameterMmForSize: "Medium (5.5 cm)" -> 55 mm, kept between 40 and 70. */
export function discDiameterMmForSize(sizeLabel) {
  const match = /([\d.]+)\s*cm/i.exec(sizeLabel ?? '')
  const cm = match ? parseFloat(match[1]) : 5
  return Math.min(70, Math.max(40, Math.round(cm * 10)))
}
