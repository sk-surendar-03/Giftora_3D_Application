// What the Lithophane Lamp Creator's download buttons do for each mesh status, and how the files are named.
// Pure (no DOM, no React) so it can be tested in node.
import { normalizeMeshStatus } from '../photoLampStudio/photoLampOrder.js'
import { partitionLampParts, mergeLampParts } from './lampOrder.js'
import { validateLampMesh, validateLampMeshGroups } from './lampValidation'
import { safeFilename } from './engine/export/download'

/** Groups the generated parts into the three files an order stores and runs the real mesh check on them. */
export function checkLampParts(parts) {
  const groups = partitionLampParts(parts)
  const base = mergeLampParts(groups.base, 'base')

  if (groups.panel.length > 1) {
    // Polygon lamp: N physically-separate side panels are validated individually.
    // Merging them into one mesh would falsely trigger the multiple_components warning.
    const cap = mergeLampParts(groups.cap, 'lid')
    return validateLampMeshGroups({ panels: groups.panel, base, cap })
  }

  const panel = mergeLampParts(groups.panel, 'lithophane')

  if (groups.cap.length > 1) {
    // Multiple cap parts (e.g. the LED frame variant: frame + back) touch or overlap at their
    // seam. Merging them into one mesh produces false non-manifold edges at the junction.
    // Validate each part individually — same approach as polygon panels above.
    return validateLampMeshGroups({ panels: [panel, ...groups.cap], base, cap: null })
  }

  const cap = mergeLampParts(groups.cap, 'lid')
  return validateLampMesh({ panel, base, cap })
}

export const PART_FILE_LABELS = { panel: 'Lamp', base: 'Base', cap: 'Lid and frame' }

/** [{ key, label, status }] for the parts that exist, in a fixed order. */
export function partStatusList(report) {
  if (!report || !report.parts) return []
  return ['panel', 'base', 'cap']
    .filter((key) => report.parts[key])
    .map((key) => ({ key, label: PART_FILE_LABELS[key], status: report.parts[key] }))
}

/**
 * Download policy for a checked lamp.
 *  VALID         exports normally.
 *  WARNING       exports; the warning is shown and recorded in the filename-free notice.
 *  NEEDS_REVIEW  exports, labelled "needs review" (file name and notice), never as a finished file.
 *  INVALID       never exported as a validated file: the buttons are disabled with the reason.
 *  anything else (no check yet) is treated as not allowed: nothing is exported without a real check.
 */
export function exportDecision(status) {
  const s = normalizeMeshStatus(status)
  if (s === 'VALID') return { status: s, allowed: true, suffix: '', notice: null }
  if (s === 'WARNING') {
    return {
      status: s,
      allowed: true,
      suffix: '',
      notice: 'The 3D check found small issues that should not stop printing. They are recorded with this file.',
    }
  }
  if (s === 'NEEDS_REVIEW') {
    return {
      status: s,
      allowed: true,
      suffix: '-needs-review',
      notice: 'This file has defects that may need repair before printing, so it is labelled "needs review".',
    }
  }
  if (s === 'INVALID') {
    return {
      status: s,
      allowed: false,
      suffix: '-invalid-not-for-production',
      notice: 'This lamp has a 3D defect, so it cannot be downloaded as a finished file. Change a setting and try again.',
    }
  }
  return {
    status: null,
    allowed: false,
    suffix: '',
    notice: 'The 3D check has not finished yet.',
  }
}

const slug = (text) =>
  String(text || 'lamp')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24) || 'lamp'

/** giftora-lamp-cylinder-109x109x138mm[-needs-review].ext */
export function lampFilename(shapeId, dimensionsMm, suffix, ext) {
  const d = dimensionsMm || {}
  const size = [d.widthMm, d.depthMm, d.heightMm].map((n) => Math.max(0, Math.round(Number(n) || 0))).join('x')
  return safeFilename(`giftora-lamp-${slug(shapeId)}-${size}mm${suffix || ''}`, ext)
}

/** Readable text for any error a download or order can raise. Never raw JSON, never a stack trace. */
export function readableLampError(err, fallback = 'Something went wrong. Please try again.') {
  const message = typeof err === 'string' ? err : err?.message
  if (!message || /^\s*[{[]/.test(message)) return fallback
  return String(message).slice(0, 300)
}
