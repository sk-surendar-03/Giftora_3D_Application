// Removes lamp designs that were never ordered (see modules/lithophaneDesigner/lithophaneCleanup.js).
//
//   npm run cleanup:lamps --workspace=apps/backend -- --days 14 --dry-run     (only counts, deletes nothing)
//   npm run cleanup:lamps --workspace=apps/backend -- --days 14               (deletes)
import 'dotenv/config'
import { prisma } from '../config/db.js'
import { cleanupAbandonedLithophaneDesigns, megabytes } from '../modules/lithophaneDesigner/lithophaneCleanup.js'

const args = process.argv.slice(2)
const flag = (name) => args.includes(`--${name}`)
const value = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}

const days = Number(value('days', '14'))
const dryRun = flag('dry-run')
const limit = Number(value('limit', '1000'))

try {
  const r = await cleanupAbandonedLithophaneDesigns({ olderThanDays: days, dryRun, limit })
  console.log(
    dryRun
      ? `DRY RUN: ${r.found} lamp designs older than ${days} days are in no cart and on no order: ${r.files} files, about ${megabytes(r.bytes)} MB. Nothing was deleted.`
      : `Deleted ${r.deleted} of ${r.found} lamp designs older than ${days} days: ${r.files} files, about ${megabytes(r.bytes)} MB freed. Kept (could not remove): ${r.failed}.`
  )
  if (r.found >= limit) console.log(`There may be more: run it again (it handles ${limit} designs at a time).`)
} catch (err) {
  console.error(err.message)
  process.exitCode = 1
} finally {
  await prisma.$disconnect()
}
