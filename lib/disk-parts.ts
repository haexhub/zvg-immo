// How the dashboard splits the used disk space.

import type { DiskBreakdown } from '~/server/utils/disk-usage'

/** Database and cache are on the disk; the rest of the space used at that time
 *  is everything the app cannot see. Photos and raw archive are not part of it:
 *  they live in object storage. */
export function diskParts(used: number | null, breakdown: DiskBreakdown) {
  const known = (['database', 'cache'] as const).map((key) => ({ key, bytes: breakdown[key] }))
  // With the total or a part unmeasured the rest is unknown too.
  const rest = used == null || known.some((part) => part.bytes == null)
    ? null
    : Math.max(0, used - known.reduce((sum, part) => sum + part.bytes!, 0))
  return [...known, { key: 'other' as const, bytes: rest }]
    .map((part) => ({ ...part, share: used && part.bytes != null ? part.bytes / used : 0 }))
}
