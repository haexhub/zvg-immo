import type { Auction } from '~/types/auction'
import { PL_BASE, UA, SEARCH_PATH, LIST_PAGE_SIZE } from './constants'
import { formatPln } from './text'

/** One lot of the public auction search. A notice can offer several lots. */
export interface SearchItem {
  noticeId: number
  estimate: number | null
  openingValue: number | null
  /** Base64 thumbnail of the lot's main photo, embedded in the page. */
  mainPhoto: string | null
}

const MAX_SEARCH_PAGES = 80
const MAX_PHOTOS = 4

// Nuxt serialises its payload as a flat array whose containers hold indices;
// these wrappers only mark Vue reactivity and point at the real value.
const WRAPPERS = new Set(['Reactive', 'ShallowReactive', 'Ref', 'ShallowRef'])

function resolve(payload: unknown[], index: number, depth = 0): unknown {
  const value = payload[index]
  if (depth > 8 || value === null || typeof value !== 'object') return value ?? null
  if (Array.isArray(value)) {
    if (typeof value[0] === 'string' && WRAPPERS.has(value[0])) return resolve(payload, value[1] as number, depth)
    return value.map((i) => resolve(payload, i as number, depth + 1))
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, i]) => [key, resolve(payload, i as number, depth + 1)]),
  )
}

export function parseSearchHtml(html: string): { items: SearchItem[]; count: number } {
  const json = html.match(/<script[^>]*id="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)?.[1]
  if (!json) throw new Error('PL search page without payload (WAF/error?)')
  const payload = JSON.parse(json) as unknown[]
  const root = resolve(payload, 0) as { data?: { 'search-items'?: { items?: SearchItem[]; count?: number } } }
  const search = root?.data?.['search-items']
  if (!Array.isArray(search?.items)) throw new Error('PL search page without search items')
  return { items: search.items, count: search.count ?? search.items.length }
}

async function fetchSearchPage(offset: number): Promise<{ items: SearchItem[]; count: number }> {
  const params = new URLSearchParams({ mainCategory: 'REAL_ESTATE', limit: String(LIST_PAGE_SIZE) })
  if (offset > 0) params.set('offset', String(offset))
  const url = `${PL_BASE}${SEARCH_PATH}?${params}`
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' },
    signal: AbortSignal.timeout(30_000),
  })
  if (!res.ok) throw new Error(`PL search fetch failed: ${res.status} ${url}`)
  return parseSearchHtml(await res.text())
}

/** All lots of the auction search; a page weighs several MB, so two are fetched at a time. */
export async function fetchSearchItems(): Promise<SearchItem[]> {
  const first = await fetchSearchPage(0)
  const items = first.items
  const pages = Math.min(Math.ceil(first.count / LIST_PAGE_SIZE), MAX_SEARCH_PAGES)
  for (let page = 1; page < pages; page += 2) {
    const batch = [page, page + 1].filter((p) => p < pages)
    const results = await Promise.all(batch.map((p) => fetchSearchPage(p * LIST_PAGE_SIZE)))
    for (const result of results) items.push(...result.items)
  }
  return items
}

function photoDataUrl(base64: string): string | null {
  if (base64.startsWith('/9j/')) return `data:image/jpeg;base64,${base64}`
  if (base64.startsWith('iVBOR')) return `data:image/png;base64,${base64}`
  return null
}

/** Attaches the lots' photos, and the prices of single-lot notices. */
export function applySearchItems(auctions: Auction[], items: SearchItem[]): void {
  const byNotice = new Map<string, SearchItem[]>()
  for (const item of items) {
    const key = String(item.noticeId)
    const lots = byNotice.get(key)
    if (lots) lots.push(item)
    else byNotice.set(key, [item])
  }
  for (const auction of auctions) {
    const lots = byNotice.get(auction.externalId)
    if (!lots) continue
    const photos = new Set<string>()
    for (const lot of lots) {
      const url = lot.mainPhoto ? photoDataUrl(lot.mainPhoto) : null
      if (url && photos.size < MAX_PHOTOS) photos.add(url)
    }
    if (photos.size) {
      auction.photoUrls = [...photos]
      auction.photoCount = photos.size
    }
    // Several lots carry one price each and no figure for the notice.
    if (lots.length !== 1) continue
    const { estimate, openingValue } = lots[0]!
    if (openingValue) auction.startingBid = Math.round(openingValue)
    if (estimate) {
      auction.marketValue = Math.round(estimate)
      auction.currency = 'PLN'
      auction.marketValueText = formatPln(Math.round(estimate))
    }
  }
}
