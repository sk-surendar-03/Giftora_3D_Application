// How big the lamp panel's STL will be at a given file detail, worked out from the live preview's slots BEFORE the
// big file is built. An order has a size limit; building a multi-million-triangle file only to throw it away (and
// build it again smaller) is what made a cylinder lamp take minutes and could run a phone out of memory.
import { QUALITY_RES, thinnest } from '../lithobox/litho/build'
import { triangleEstimate } from '../lithobox/litho/mesh'
import { STL_BYTES_PER_TRIANGLE, STL_HEADER_BYTES } from './exportRun'

interface SlotLike {
  width: number
  height: number
  thickness: number
  pictureOf?: unknown
  wrap?: { radius?: number; open?: boolean }
}

/** Estimated panel STL bytes at `quality` ('fine' | 'normal' | 'draft'); null when it cannot be told. */
export function estimatePanelBytes(lithobox: { slots?: SlotLike[]; params?: Record<string, unknown> } | null | undefined, quality: string): number | null {
  const slots = lithobox?.slots
  const params = lithobox?.params
  const resolution = QUALITY_RES[quality]
  if (!slots || !params || !resolution) return null
  let triangles = 0
  for (const s of slots) {
    if (s.pictureOf) continue
    triangles += triangleEstimate({
      width: s.width,
      height: s.height,
      thickness: s.thickness,
      margin: Number(params.lithoMargin ?? 2),
      minThickness: thinnest(s as never, params as never),
      resolution,
      wrapRadius: s.wrap?.radius,
      wrapOpen: s.wrap?.open,
    })
  }
  return STL_HEADER_BYTES + triangles * STL_BYTES_PER_TRIANGLE
}
