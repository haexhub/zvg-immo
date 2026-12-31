import { describe, expect, it } from 'vitest'

import { COUNTRY_NAMES } from './countries'
import { OSM_IMPORT_CATALOG } from './osm-import-catalog'

const codes = OSM_IMPORT_CATALOG.map((entry) => entry.iso2)

describe('OSM import catalog', () => {
  it('covers every country the app knows, so a new one cannot be forgotten', () => {
    const missing = Object.keys(COUNTRY_NAMES).filter((code) => !codes.includes(code))
    expect(missing).toEqual([])
  })

  it('lists each country once', () => {
    expect(new Set(codes).size).toBe(codes.length)
  })

  // The host job puts these values into shell commands and SQL.
  it('holds only values that are safe in a shell command', () => {
    for (const entry of OSM_IMPORT_CATALOG) {
      expect(entry.iso2).toMatch(/^[a-z]{2}$/)
      expect(entry.geofabrikPath).toMatch(/^[a-z]+(-[a-z]+)*(\/[a-z]+(-[a-z]+)*)+$/)
      expect(Number.isInteger(entry.timeoutSeconds) && entry.timeoutSeconds > 0).toBe(true)
      expect(Number.isInteger(entry.minFreeGb) && entry.minFreeGb > 0).toBe(true)
    }
  })

  it('always imports Switzerland, which has no crawler but borders Germany', () => {
    expect(OSM_IMPORT_CATALOG.filter((entry) => entry.always).map((entry) => entry.iso2)).toEqual(['ch'])
  })
})
