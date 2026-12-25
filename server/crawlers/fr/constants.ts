import type { RegionInfo } from '../types'

export const FR_BASE = 'https://www.licitor.com'
export const COUNTRY = 'fr'
export const PLATFORM_ID = 'fr-licitor'
export const UA = 'Mozilla/5.0 (X11; Linux x86_64) Gecko/20100101 Firefox/130.0'

/** Licitor has no user-facing sub-region filter of its own — the "grandes
 *  régions" below are purely an internal listing/pagination split (see
 *  FR_LIST_REGIONS) that together cover all of France. */
export const FR_REGIONS: readonly RegionInfo[] = [
  { code: 'all', name: 'Frankreich' },
] as const

export const REGION_NAME = 'Frankreich'

/** The 6 "grande région" listing pages that together enumerate every
 *  upcoming judicial real-estate auction in France; each is paginated
 *  (see list.ts). Slugs taken from the site's own navigation. */
export const FR_LIST_REGIONS: readonly string[] = [
  'bretagne-grand-ouest',
  'centre-loire-limousin',
  'paris-et-ile-de-france',
  'regions-du-nord-est',
  'sud-est-mediterrannee',
  'sud-ouest-pyrenees',
] as const

/** robots.txt disallows /data/pub/ for all crawlers except these two folders:
 *  gallery photos and the sale documents linked at the foot of an ad. Nothing
 *  else below it may be fetched or surfaced. */
export const DATA_PATH = '/data/pub/'
export const ALLOWED_DATA_PATHS = ['/data/pub/pic/', '/data/pub/media/annonce/'] as const
