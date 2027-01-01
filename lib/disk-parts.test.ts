import { describe, expect, it } from 'vitest'
import { diskParts } from './disk-parts'

const breakdown = { photos: 68, rawArchive: 98, database: 127, cache: 43, tables: [] }

describe('diskParts', () => {
  it('leaves object storage out of the disk, which does not hold it', () => {
    expect(diskParts(248, breakdown)).toEqual([
      { key: 'database', bytes: 127, share: 127 / 248 },
      { key: 'cache', bytes: 43, share: 43 / 248 },
      { key: 'other', bytes: 78, share: 78 / 248 },
    ])
  })

  it('does not know the rest when the disk or a part is unmeasured', () => {
    expect(diskParts(null, breakdown).at(-1)).toEqual({ key: 'other', bytes: null, share: 0 })
    expect(diskParts(248, { ...breakdown, cache: null }).at(-1)).toEqual({ key: 'other', bytes: null, share: 0 })
  })
})
