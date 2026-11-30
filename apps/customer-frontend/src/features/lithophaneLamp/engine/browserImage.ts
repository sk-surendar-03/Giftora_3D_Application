// Browser-only image helpers (canvas). Pure maths lives in tone.ts and uploadValidation.ts.
// Photos stay in the browser: nothing here uploads anywhere.
import { loadImageElement } from '../../photoLampStudio/geometry/imageProcessor'
import type { ImageTransform, ThicknessGrid, ToneSettings } from '../types'
import { outputSize, toPreviewPixels, toThicknessGrid } from './tone'
import {
  validateImageBytes,
  validateImageDimensions,
  validateUploadFile,
  workingSize,
  type UploadErrorCode,
} from './uploadValidation'

export interface LoadedPhoto {
  name: string
  originalWidth: number
  originalHeight: number
  // Photo drawn at working size (longest side <= 2000 px).
  source: HTMLCanvasElement
}

export class PhotoLoadError extends Error {
  code: UploadErrorCode
  constructor(code: UploadErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

export const DEFAULT_TRANSFORM: ImageTransform = {
  rotationDeg: 0,
  flipH: false,
  flipV: false,
  zoom: 1,
  panX: 0,
  panY: 0,
  cropAspect: 'free',
}

export async function loadPhotoFile(file: File): Promise<LoadedPhoto> {
  const fileCheck = validateUploadFile(file)
  if (!fileCheck.ok) throw new PhotoLoadError(fileCheck.code, fileCheck.message)

  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer())
  const bytesCheck = validateImageBytes(head)
  if (!bytesCheck.ok) throw new PhotoLoadError(bytesCheck.code, bytesCheck.message)

  let img: HTMLImageElement
  try {
    img = await loadImageElement(file)
  } catch {
    throw new PhotoLoadError('UNREADABLE', 'We could not read that photo. Please try a different one.')
  }

  const dims = validateImageDimensions(img.naturalWidth, img.naturalHeight)
  if (!dims.ok) throw new PhotoLoadError(dims.code, dims.message)

  const size = workingSize(img.naturalWidth, img.naturalHeight)
  const source = document.createElement('canvas')
  source.width = size.width
  source.height = size.height
  const ctx = source.getContext('2d')
  if (!ctx) throw new PhotoLoadError('UNREADABLE', 'Your browser could not prepare that photo.')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, size.width, size.height)

  return { name: file.name, originalWidth: img.naturalWidth, originalHeight: img.naturalHeight, source }
}

// Draws the cropped, rotated, zoomed photo into a canvas of the requested size.
export function renderCropped(source: HTMLCanvasElement, t: ImageTransform, outW: number, outH: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = outW
  canvas.height = outH
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Canvas is not available in this browser.')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, outW, outH)
  ctx.imageSmoothingQuality = 'high'

  const rad = (t.rotationDeg * Math.PI) / 180
  const quarter = Math.round(t.rotationDeg / 90) % 2 !== 0
  const visW = quarter ? source.height : source.width
  const visH = quarter ? source.width : source.height
  const cover = Math.max(outW / visW, outH / visH)
  const zoom = Math.min(4, Math.max(0.5, t.zoom))

  ctx.save()
  ctx.translate(outW / 2 + (t.panX / 100) * (outW / 2), outH / 2 + (t.panY / 100) * (outH / 2))
  ctx.rotate(rad)
  ctx.scale(t.flipH ? -1 : 1, t.flipV ? -1 : 1)
  ctx.scale(cover * zoom, cover * zoom)
  ctx.drawImage(source, -source.width / 2, -source.height / 2)
  ctx.restore()
  return canvas
}

export interface ThicknessSource {
  grid: ThicknessGrid
  width: number
  height: number
}

// Builds the thickness grid at a chosen sample width (height follows the crop shape).
export function buildThicknessSource(
  photo: LoadedPhoto,
  transform: ImageTransform,
  tone: ToneSettings,
  sampleWidth: number
): ThicknessSource {
  const out = outputSize(photo.source.width, photo.source.height, transform.rotationDeg, transform.cropAspect, sampleWidth)
  const canvas = renderCropped(photo.source, transform, out.width, out.height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Canvas is not available in this browser.')
  const rgba = ctx.getImageData(0, 0, out.width, out.height).data
  return { grid: toThicknessGrid(rgba, out.width, out.height, tone), width: out.width, height: out.height }
}

// Greyscale picture of what the lamp will show, for the editor preview.
export function renderTonePreview(
  photo: LoadedPhoto,
  transform: ImageTransform,
  tone: ToneSettings,
  target: HTMLCanvasElement,
  maxSide: number
): void {
  const out = outputSize(photo.source.width, photo.source.height, transform.rotationDeg, transform.cropAspect, maxSide)
  const cropped = renderCropped(photo.source, transform, out.width, out.height)
  const cctx = cropped.getContext('2d', { willReadFrequently: true })
  if (!cctx) return
  const rgba = cctx.getImageData(0, 0, out.width, out.height).data
  target.width = out.width
  target.height = out.height
  const tctx = target.getContext('2d')
  if (!tctx) return
  tctx.putImageData(new ImageData(toPreviewPixels(rgba, tone), out.width, out.height), 0, 0)
}
