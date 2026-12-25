import type { RegionInfo } from '../types'

export const CA_BASE = 'https://www.ontariotaxsales.ca'
export const COUNTRY = 'ca'
export const PLATFORM_ID = 'ca-ontariotaxsales'
export const UA = 'Mozilla/5.0 (X11; Linux x86_64) Gecko/20100101 Firefox/130.0'

/** Public JSON behind the site's own map of upcoming sales; one entry per
 *  property. Members-only values arrive masked and stay unused. */
export const MAP_URL = `${CA_BASE}/wp-json/ots/v1/map-view`
export const PAGE_SIZE = 500

/** Ontario is the only Canadian province where municipal tax sales are
 *  published as a public, structured, server-rendered feed — it holds
 *  effectively all publicly crawlable Canadian tax-sale data. */
export const CA_REGIONS: readonly RegionInfo[] = [
  { code: 'on', name: 'Ontario' },
] as const

export const REGION_NAME = 'Ontario'
