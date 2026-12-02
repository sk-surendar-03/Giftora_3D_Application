// Giftora glue (not from Lithobox). In Lithobox a picture is a photo placed on a slot with its own crop
// and tone (src/ui/pictures.ts, litho/image.ts sampleLuminance). Giftora has one photo, cropped and
// toned by its own editor into a darkness grid; this turns that grid into Lithobox's Luminance grids
// per slot, the way src/main.ts pictureGrids() does, so litho/build.ts gets exactly its usual input.
import type { PanelSlot, ParamValues } from './core/types'
import { photoSlots, stitchRound } from './litho/build'
import { sampleSize } from './litho/image'
import type { Luminance } from './litho/mesh'
import { makeSampler } from '../engine/thickness'
import type { ThicknessGrid } from '../types'

/** Grayscale grids of the photo for every picture slot at a resolution, cropped to the slot's picture area. */
export function pictureGrids(slots: PanelSlot[], params: ParamValues, photo: ThicknessGrid, fit: 'cover' | 'contain', resolution: number): Record<string, Luminance> {
  const out: Record<string, Luminance> = {}
  photoSlots(slots, params).forEach(({ id, width, height }, index) => {
    const { cols, rows } = sampleSize(width, height, resolution)
    // the first face shows the photo; the others their own picture when there is one, else the same photo
    const source = index === 0 ? photo : (photo.more?.[index - 1] ?? photo)
    const sampler = makeSampler(source, width, height, fit)
    const data = new Float32Array(cols * rows)
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) data[y * cols + x] = 1 - sampler.at((x + 0.5) / cols, (y + 0.5) / rows)
    out[id] = { cols, rows, data }
  })
  // several photos round one wrap make one picture (the same as src/main.ts)
  for (const s of slots) {
    const ids = Array.from({ length: s.pictures ?? 0 }, (_, i) => `${s.id}${i + 1}`)
    if (ids.length < 2) continue
    const strips = ids.map((id) => out[id])
    for (const id of ids) delete out[id]
    if (strips.some((g) => g)) out[s.id] = stitchRound(strips)
  }
  return out
}
