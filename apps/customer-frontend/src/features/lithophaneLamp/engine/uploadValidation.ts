// Pure upload checks. Nothing here touches the DOM or the network, so it is unit-testable.

export const UPLOAD_LIMITS = {
  maxBytes: 15 * 1024 * 1024,
  minSidePx: 200,
  maxSidePx: 6000,
  workingMaxSidePx: 2000,
  allowedMime: ['image/jpeg', 'image/png', 'image/webp'] as readonly string[],
  allowedExt: ['jpg', 'jpeg', 'png', 'webp'] as readonly string[],
}

export type UploadErrorCode =
  | 'NO_FILE'
  | 'EMPTY_FILE'
  | 'BAD_TYPE'
  | 'TOO_LARGE'
  | 'NOT_AN_IMAGE'
  | 'TOO_SMALL'
  | 'TOO_BIG_DIMENSIONS'
  | 'UNREADABLE'

export type ValidationResult = { ok: true } | { ok: false; code: UploadErrorCode; message: string }

const fail = (code: UploadErrorCode, message: string): ValidationResult => ({ ok: false, code, message })

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase()
}

export function validateUploadFile(file: { name?: string; type?: string; size?: number } | null | undefined): ValidationResult {
  if (!file) return fail('NO_FILE', 'Please choose a photo to upload.')
  const size = file.size ?? 0
  if (size <= 0) return fail('EMPTY_FILE', 'That file is empty. Please choose another photo.')
  if (size > UPLOAD_LIMITS.maxBytes) {
    const mb = (size / (1024 * 1024)).toFixed(1)
    return fail('TOO_LARGE', `That photo is ${mb} MB. Please use a photo under 15 MB.`)
  }
  const ext = extensionOf(file.name ?? '')
  const mimeOk = !!file.type && UPLOAD_LIMITS.allowedMime.includes(file.type)
  const extOk = UPLOAD_LIMITS.allowedExt.includes(ext)
  if (!mimeOk || !extOk) return fail('BAD_TYPE', 'Please upload a JPG, PNG or WebP photo.')
  return { ok: true }
}

// Checks the first bytes of the file so a renamed non-image is rejected.
export function sniffImageType(bytes: Uint8Array): 'jpeg' | 'png' | 'webp' | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg'
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'png'
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'webp'
  }
  return null
}

export function validateImageBytes(bytes: Uint8Array): ValidationResult {
  return sniffImageType(bytes)
    ? { ok: true }
    : fail('NOT_AN_IMAGE', 'That file does not look like a real JPG, PNG or WebP photo.')
}

export function validateImageDimensions(width: number, height: number): ValidationResult {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return fail('UNREADABLE', 'We could not read that photo. Please try a different one.')
  }
  if (Math.min(width, height) < UPLOAD_LIMITS.minSidePx) {
    return fail(
      'TOO_SMALL',
      `That photo is only ${width} × ${height} px. Please use one at least ${UPLOAD_LIMITS.minSidePx} px on each side.`
    )
  }
  if (Math.max(width, height) > UPLOAD_LIMITS.maxSidePx) {
    return fail(
      'TOO_BIG_DIMENSIONS',
      `That photo is ${width} × ${height} px. Please use one no larger than ${UPLOAD_LIMITS.maxSidePx} px on its longest side.`
    )
  }
  return { ok: true }
}

// Size the photo is downscaled to before any processing.
export function workingSize(width: number, height: number): { width: number; height: number; scale: number } {
  const longest = Math.max(width, height)
  const scale = longest > UPLOAD_LIMITS.workingMaxSidePx ? UPLOAD_LIMITS.workingMaxSidePx / longest : 1
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), scale }
}
