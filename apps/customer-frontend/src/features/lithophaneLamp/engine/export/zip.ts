import { strToU8, zipSync, type Zippable } from 'fflate'

export interface ZipEntry {
  path: string
  data: Uint8Array | string
}

// Fixed timestamp so identical input always produces identical bytes.
const FIXED_TIME = new Date('2000-01-01T00:00:00Z')

// Entries are written in the order given; for a 3MF the content-types part must come first.
export function zipFiles(entries: ZipEntry[], opts: { level?: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 } = {}): Uint8Array {
  const files: Zippable = {}
  for (const entry of entries) {
    const bytes = typeof entry.data === 'string' ? strToU8(entry.data) : entry.data
    files[entry.path] = [bytes, { level: opts.level ?? 4, mtime: FIXED_TIME }]
  }
  return zipSync(files)
}
