// NFC sticker pocket for the round charms: a shallow round recess in the back,
// centred on the disc. Same sticker sizes, 0.4 mm clearance, 1 mm depth and
// 1.2 mm minimum wall as the standard keychain pocket.

import { MANIFOLD_SCALE } from '../../customiser/geometry/build/manifoldUtils.js'
import { NFC_POCKET_SIZES_MM } from '../../customiser/geometry/styles/styleBuilder.js'

const CLEARANCE_MM = 0.4
const DEPTH_MM = 1
const WALL_MM = 1.2

/**
 * Cuts the NFC pocket out of the disc's base solid.
 * @returns {{ base: object, pocket: { stickerMm: number, diameterMm: number, depthMm: number, safe: boolean } } | null} null when no pocket was asked for
 */
export function cutDiscNfcPocket(wasm, baseSolid, input, discRadiusMm, baseThicknessMm) {
  const stickerMm = NFC_POCKET_SIZES_MM.includes(input.nfcPocketMm) ? input.nfcPocketMm : 0
  if (!stickerMm) return null
  const diameterMm = stickerMm + CLEARANCE_MM
  const safe = diameterMm / 2 + WALL_MM <= discRadiusMm
  const depthMm = Math.min(DEPTH_MM, baseThicknessMm - 0.6)
  if (!safe || depthMm <= 0) return { base: baseSolid, pocket: { stickerMm, diameterMm, depthMm: 0, safe: false } }
  const section = wasm.CrossSection.circle((diameterMm / 2) * MANIFOLD_SCALE, 96)
  const cutter = section.extrude(Math.round(depthMm * MANIFOLD_SCALE))
  section.delete()
  const cut = baseSolid.subtract(cutter)
  cutter.delete()
  baseSolid.delete()
  return { base: cut, pocket: { stickerMm, diameterMm, depthMm, safe: true } }
}

export function nfcUnsafeIssue(pocket) {
  return { severity: 'error', code: 'nfc-pocket-unsafe', message: `The ${pocket.stickerMm} mm NFC sticker pocket does not fit this disc. Use a smaller sticker or a larger size.` }
}
