import { prisma } from '../../config/db.js'
import { getStorage } from '../storage/storage.js'

// Lamp designs that were never ordered.
//
// Tapping "Continue to cart" on a lamp stores its files (the panel STL can be 10 to 28 MB) on the server, even when the
// customer never buys. Nothing removed them, so they would pile up on the disk (the database lives on the same disk).
// This removes a design, its files and its row, only when ALL of these hold:
//   - it is older than `olderThanDays` (never less than MIN_DAYS), and
//   - it is in no cart, and
//   - it is on no order (an ordered design is never touched).
// A cart item that was removed leaves its design with no cart, so abandoned designs are caught too.

export const MIN_DAYS = 3
const DAY_MS = 24 * 60 * 60 * 1000

// the same key the service stores a lid / frame STL under (see lithophaneDesignService.js capStlKey)
const capKeyOf = (design) => {
  const sha = design.designConfig?.capStl?.sha256
  return sha ? `photo-lamp-designs/${design.userId}/${design.id}/cap_${sha}.stl` : null
}

export function storageKeysOf(design) {
  const keys = [design.stlKey, design.baseStlKey, design.previewKey, capKeyOf(design)]
  if (Array.isArray(design.photoKeys)) for (const p of design.photoKeys) keys.push(p?.photoKey)
  return keys.filter((k) => typeof k === 'string' && k.length > 0)
}

function bytesOf(design) {
  const cap = design.designConfig?.capStl?.sizeBytes ?? 0
  return (design.stlSizeBytes ?? 0) + (design.baseStlSizeBytes ?? 0) + (design.previewSizeBytes ?? 0) + (Number(cap) || 0)
}

/**
 * @param {object} options
 * @param {number} options.olderThanDays  designs younger than this are kept (at least MIN_DAYS)
 * @param {boolean} [options.dryRun]      count only, delete nothing
 * @param {number} [options.limit]        designs handled per run
 */
export async function cleanupAbandonedLithophaneDesigns({
  olderThanDays,
  dryRun = false,
  limit = 200,
  now = new Date(),
  db = prisma,
  storage = getStorage(),
} = {}) {
  const days = Number(olderThanDays)
  if (!Number.isFinite(days) || days < MIN_DAYS) {
    throw new Error(`Refusing to clean up designs younger than ${MIN_DAYS} days.`)
  }
  const cutoff = new Date(now.getTime() - days * DAY_MS)
  const designs = await db.lithophaneDesign.findMany({
    where: { createdAt: { lt: cutoff }, cartItems: { none: {} }, orderItems: { none: {} } },
    orderBy: { createdAt: 'asc' },
    take: limit,
  })

  const result = { found: designs.length, deleted: 0, files: 0, bytes: 0, failed: 0, dryRun }
  for (const design of designs) {
    const keys = storageKeysOf(design)
    if (dryRun) {
      result.files += keys.length
      result.bytes += bytesOf(design)
      continue
    }
    try {
      for (const key of keys) {
        await storage.delete(key)
        result.files += 1
      }
      await db.lithophaneDesign.delete({ where: { id: design.id } })
      result.deleted += 1
      result.bytes += bytesOf(design)
    } catch (err) {
      // e.g. someone put the design in a cart a moment ago (the row is then protected): leave it for the next run
      result.failed += 1
      console.error('[lamp cleanup] kept design', design.id, '-', err?.message || err)
    }
  }
  return result
}

export const megabytes = (bytes) => Math.round((bytes / (1024 * 1024)) * 10) / 10
