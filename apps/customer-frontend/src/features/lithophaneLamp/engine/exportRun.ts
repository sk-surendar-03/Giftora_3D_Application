// How the live preview and the downloaded / ordered file relate.
//
//  - The live preview is built from the SAME parameters as the file, at the coarse 'preview' sampling
//    pitch, from a small photo grid. It only has to look right and stay responsive.
//  - A download or an order builds the lamp again from the full-size photo grid at the file detail
//    the customer chose ('normal' about 0.4 mm, 'fine' about 0.25 mm). Only the sampling pitch
//    differs: every size, thickness and option is identical.
//  - An order has a file-size limit. If the panel would be too large, the detail is lowered one
//    step at a time and the customer is told.
//
// This module holds no DOM and no React so it can be tested in node.
import type { LampParams, LampResult, LampShapeId, ThicknessGrid } from '../types'

export const PREVIEW_QUALITY = 'preview'
export const PREVIEW_SAMPLE_WIDTH = 320
export const EXPORT_SAMPLE_WIDTH = 800

// Detail steps tried for a file, finest first. 'preview' is never used for a file.
export const EXPORT_QUALITY_LADDER = ['fine', 'normal', 'draft', 'compact'] as const
export type ExportQuality = (typeof EXPORT_QUALITY_LADDER)[number]

export const STL_HEADER_BYTES = 84
export const STL_BYTES_PER_TRIANGLE = 50

export const QUALITY_LABELS: Record<ExportQuality, string> = {
  fine: 'Fine (about 0.25 mm)',
  normal: 'Normal (about 0.4 mm)',
  draft: 'Draft (about 0.6 mm)',
  compact: 'Compact (small file for phones)',
}

export function normalizeExportQuality(value: unknown): ExportQuality {
  return value === 'fine' || value === 'draft' || value === 'compact' ? value : 'normal'
}

/** The parameters the live preview is built from: identical to the lamp's, at the preview detail. */
export function livePreviewParams(params: LampParams): LampParams {
  return { ...params, quality: PREVIEW_QUALITY }
}

/** Triangles in the files an order stores as the lamp panel (the lithophane, or the shade when there is none). */
export function panelTriangleCount(result: Pick<LampResult, 'parts'>): number {
  const hasLithophane = result.parts.some((p) => p.name === 'lithophane')
  let triangles = 0
  for (const part of result.parts) {
    if (part.name === 'lithophane' || (!hasLithophane && part.name === 'shade')) triangles += part.indices.length / 3
  }
  return triangles
}

export function stlBytesForTriangles(triangles: number): number {
  return STL_HEADER_BYTES + triangles * STL_BYTES_PER_TRIANGLE
}

export interface FullGenerateDeps {
  makeGrid(sampleWidth: number): ThicknessGrid
  generate(
    shapeId: LampShapeId,
    params: LampParams,
    grid: ThicknessGrid,
    onProgress: (fraction: number, label: string) => void
  ): Promise<LampResult>
}

export interface FullGenerateOptions {
  // Largest panel STL an order may carry. Omit for a plain download.
  maxPanelBytes?: number
  // Panel STL size (bytes) expected at a detail, from the live preview. A detail that would clearly not fit is
  // skipped without being built (the last detail is always built).
  estimateBytes?: (quality: ExportQuality) => number | null
  onProgress?: (fraction: number, label: string) => void
}

export interface FullResult {
  result: LampResult
  grid: ThicknessGrid
  quality: ExportQuality
  // The exact parameters the file was built from (quality included).
  params: LampParams
  lowered: boolean
  note: string | null
}

export class FullGenerateError extends Error {
  code: 'TOO_LARGE' | 'CANCELLED' | 'FAILED'
  constructor(code: FullGenerateError['code'], message: string) {
    super(message)
    this.code = code
  }
}

/**
 * Builds the lamp at file detail. Tries the wanted detail first and, when `maxPanelBytes` is set and the
 * panel would not fit, steps down the ladder until it does.
 */
export async function generateFullResult(
  deps: FullGenerateDeps,
  shapeId: LampShapeId,
  params: LampParams,
  wanted: ExportQuality,
  options: FullGenerateOptions = {}
): Promise<FullResult> {
  const grid = deps.makeGrid(EXPORT_SAMPLE_WIDTH)
  const start = EXPORT_QUALITY_LADDER.indexOf(normalizeExportQuality(wanted))
  const progress = options.onProgress ?? (() => {})

  for (let i = start; i < EXPORT_QUALITY_LADDER.length; i++) {
    const quality = EXPORT_QUALITY_LADDER[i]
    if (options.maxPanelBytes !== undefined && options.estimateBytes && i < EXPORT_QUALITY_LADDER.length - 1) {
      const expected = options.estimateBytes(quality)
      // a margin: the estimate is rough, so only a clear miss is skipped
      if (expected !== null && expected > options.maxPanelBytes * 1.15) continue
    }
    const attempt = { ...params, quality }
    const result = await deps.generate(shapeId, attempt, grid, progress)
    const bytes = stlBytesForTriangles(panelTriangleCount(result))
    const fits = options.maxPanelBytes === undefined || bytes <= options.maxPanelBytes
    if (fits) {
      const lowered = i > start
      return {
        result,
        grid,
        quality,
        params: attempt,
        lowered,
        note: lowered
          ? `The detail was lowered to ${QUALITY_LABELS[quality].toLowerCase()} so the file fits the order size limit.`
          : null,
      }
    }
  }
  throw new FullGenerateError(
    'TOO_LARGE',
    'This lamp is too large to order at the lowest detail. Please make it smaller and try again.'
  )
}
