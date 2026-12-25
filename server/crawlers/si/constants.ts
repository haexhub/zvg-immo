export const SI_BASE = 'https://sodnedrazbe.si'
export const SI_API_BASE = 'https://api.sodnedrazbe.si'
export const COUNTRY = 'si'
export const PLATFORM_ID = 'si-sodnedrazbe'

export const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'

export const SI_REGIONS = [{ code: 'all', name: 'Slowenien' }] as const

export const LIST_PATH = '/public/publication/list'

/** sale_subject value "01" = "Nepremičnina" (real estate) — the other codes cover
 *  "Pravica" (rights) and "Premičnina" (movables). */
export const REAL_ESTATE_SALE_SUBJECT = '2ee072ab-7833-48e6-9e83-d9cf8d7b92f0'

/** property_kind valueCodes: "01" Zemljiška parcela (Grundstück) → land area;
 *  "02" Stavba (Gebäude) and "03" Posamezni del stavbe (Wohnung/Gebäudeteil)
 *  → living area. "04" Stavbna pravica (Baurecht) is deliberately unmapped. */
export const LAND_PROPERTY_KINDS: readonly string[] = ['01']
export const LIVING_PROPERTY_KINDS: readonly string[] = ['02', '03']

export const DETAIL_PATH = '/public/publication/single'

/** subjectType values whose building parts count as living / usable floor area;
 *  garages, storage rooms and "Drugo" (other) do not. */
export const DWELLING_SUBJECT_TYPES: readonly string[] = ['Stanovanja', 'Hiše', 'Vikendi', 'Poslovni prostori']

export const PAGE_SIZE = 100
