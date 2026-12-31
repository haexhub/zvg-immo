import type { RegionInfo } from '../types'

export const HR_BASE = 'https://ponip.fina.hr/ocevidnik-web'
export const COUNTRY = 'hr'
export const PLATFORM_ID = 'hr-fina'
/** `vrPostupka` of Fina Licitator: voluntary sales, absent from the CSV export. */
export const LICITATOR = 4
export const UA = 'Mozilla/5.0 (X11; Linux x86_64) Gecko/20100101 Firefox/130.0'

/** One national register; the county is only stated on the detail page. */
export const HR_REGIONS: readonly RegionInfo[] = [{ code: 'all', name: 'Kroatien' }] as const
