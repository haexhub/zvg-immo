import type { RegionInfo } from '../types'

export const RO_ORIGIN = 'https://prod.executori.ro'
export const RO_BASE = `${RO_ORIGIN}/repes`
export const COUNTRY = 'ro'
export const PLATFORM_ID = 'ro-repes'

/** One national register; the county is part of each address. */
export const RO_REGIONS: readonly RegionInfo[] = [{ code: 'all', name: 'Rumänien' }] as const
