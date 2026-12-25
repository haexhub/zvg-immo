import type { RegionInfo } from '../types'

export const EE_BASE = 'https://www.oksjonikeskus.ee'
export const COUNTRY = 'ee'
export const PLATFORM_ID = 'ee-oksjonikeskus'
export const UA = 'Mozilla/5.0 (X11; Linux x86_64) Gecko/20100101 Firefox/130.0'

/** The Chamber of Bailiffs and Trustees in Bankruptcy runs one nationwide
 *  portal for all court-enforced sales — no per-office split needed. */
export const EE_REGIONS: readonly RegionInfo[] = [{ code: 'all', name: 'Estland' }] as const

/** varaliik=KI restricts to kinnisvara (real estate). offers=aktiiv lists lots
 *  on sale now, offers=reg announced ones still open for registration (most of
 *  the portal); revaluation and archive are left out. */
export const LIST_PATHS = ['/?varaliik=KI&offers=aktiiv', '/?varaliik=KI&offers=reg'] as const

export const DETAIL_CONCURRENCY = 3
