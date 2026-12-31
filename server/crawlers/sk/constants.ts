import type { RegionInfo } from '../types'

export const SK_ORIGIN = 'https://www.notar.sk'
export const SK_BASE = `${SK_ORIGIN}/drazby`
export const COUNTRY = 'sk'
export const PLATFORM_ID = 'sk-notar'
export const UA = 'Mozilla/5.0 (X11; Linux x86_64) Gecko/20100101 Firefox/130.0'

/** One national register; the location is only stated in the attached scan. */
export const SK_REGIONS: readonly RegionInfo[] = [{ code: 'all', name: 'Slowakei' }] as const

export const noticeUrl = (id: string) => `${SK_BASE}/drazba?actId=${id}`

/** Notice types that take an announced auction off the market. */
export const CALLED_OFF = /upustení od|zmarení|neplatnosti/i
export const ANNOUNCEMENT = /^Oznámenie o (?:dražbe|konaní opakovanej dražby)$/i
export const RESULT = /o výsledku/i
