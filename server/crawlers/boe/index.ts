import type { Auction, CrawlResult } from '~/types/auction'
import type { CrawlOptions, PlatformCrawler } from '../types'
import { BOE_BASE, COUNTRY, ES_REGIONS, ES_REGION_NAMES } from './constants'
import { boeFetch, looksLikeCaptcha, markBoeCaptcha } from './fetch'
import { buildSearchUrl, buildPageUrl, extractBusquedaToken, parseListingHtml, PAGE_HITS } from './list'
import { enrichInBatches, type DetailInfo } from './detail'
import { parseAreas } from './areas'
import { fetchResult } from './result'
import { parseEuroEs, parseSpanishDateTime } from './text'

type AuctionDetailFields = Pick<
  Auction,
  | 'marketValueEur'
  | 'marketValueText'
  | 'description'
  | 'address'
  | 'pdfUrl'
  | 'pdfUrlUpstream'
  | 'startingBid'
  | 'attachments'
  | 'auctionDateIso'
  | 'auctionDateText'
  | 'sourceSecurityDeposit'
  | 'sourceLandAreaSqm'
  | 'sourceLivingAreaSqm'
>

const PLATFORM_ID = 'boe'

async function fetchListHtml(url: string, provincia: string): Promise<string> {
  const html = await boeFetch(url)
  // BOE shows a CAPTCHA when an IP makes too many requests in a short window
  // — the response is still 200 but the result body is the empty search form
  // wrapped around a captcha image. Detecting it lets crawlAll record the
  // failure in `errors` instead of silently returning 0 auctions.
  if (looksLikeCaptcha(html)) {
    console.warn(
      `[boe] CAPTCHA on listing for provincia ${provincia} at ${new Date().toISOString()} — arming 24h cooldown`,
    )
    await markBoeCaptcha()
    throw new Error(`BOE returned a CAPTCHA page for provincia ${provincia} — rate limit likely`)
  }
  return html
}

export function applyDetail(auction: AuctionDetailFields, info: DetailInfo): void {
  auction.marketValueEur = info.tasacionEur
  auction.marketValueText = info.tasacionText
  if (!auction.auctionDateIso && info.conclusionText) {
    auction.auctionDateText = info.conclusionText
    auction.auctionDateIso = parseSpanishDateTime(info.conclusionText)
  }
  auction.attachments = info.attachments
  auction.sourceSecurityDeposit = info.depositEur
  // The lot tab shows the first lot only; its sizes don't describe the whole auction.
  if (info.lotCount === 1) Object.assign(auction, parseAreas(info.description, info.assetType))
  // "Valor subasta" is the minimum acceptable bid, distinct from the
  // Tasación (appraisal) mapped to marketValueEur above.
  auction.startingBid = info.valorSubastaText ? parseEuroEs(info.valorSubastaText) : null
  // Verkehrswert stays the Tasación; the minimum bid ("Valor subasta") and
  // the cadastral reference only exist on the detail tabs — surface them as
  // labelled lines in the description.
  const description = [
    info.lotCount > 1 ? `Lotes: ${info.lotCount} (se muestran los datos del lote 1)` : null,
    info.description,
    info.valorSubastaText ? `Valor subasta: ${info.valorSubastaText}` : null,
    info.referenciaCatastral ? `Referencia catastral: ${info.referenciaCatastral}` : null,
    info.possession ? `Situación posesoria: ${info.possession}` : null,
    info.charges ? `Cargas: ${info.charges}` : null,
  ]
    .filter(Boolean)
    .join('\n')
  if (description) auction.description = description
  // ver=3 has the structured address; trust it over the listing's best-effort.
  if (info.address) auction.address = info.address
  // Construct the official BOE-Boletín document URL from its id. Only
  // extract the canonical `BOE-B-yyyy-N+` shape so noisy upstream text can
  // never produce a malformed pdfUrl.
  const boeId = info.anuncioBoeId?.match(/\bBOE-B-\d{4}-\d+\b/)?.[0]
  if (boeId) {
    auction.pdfUrlUpstream = `https://www.boe.es/diario_boe/txt.php?id=${encodeURIComponent(boeId)}`
    auction.pdfUrl = auction.pdfUrlUpstream
  }
}

async function enrichOne(auction: Auction): Promise<void> {
  const r = await enrichInBatches([auction], applyDetail)
  // Throw on failure (captcha cooldown, 5xx) so the enrich task leaves the
  // listing unstamped and retries it on a later run instead of dropping it.
  if (r.errors > 0) throw new Error('boe detail fetch failed', { cause: r.firstError })
}

async function crawl(opts: CrawlOptions): Promise<CrawlResult> {
  const provincia = opts.region
  const enrichDetails = opts.enrichDetails ?? true

  const html = await fetchListHtml(buildSearchUrl(provincia), provincia)
  const { totalReported, auctions } = parseListingHtml(html, provincia, PLATFORM_ID)

  // page_hits=500 is the largest the form allows — a provincia with more
  // active inmuebles continues on follow-up pages addressed via the search-
  // session token embedded in the first page. Errors mid-pagination (captcha
  // cooldown, 5xx) keep the pages fetched so far instead of failing the
  // provincia outright.
  if (totalReported != null && totalReported > auctions.length) {
    const token = extractBusquedaToken(html)
    if (!token) {
      console.warn(
        `[boe] provincia ${provincia}: ${totalReported} results reported, only ${auctions.length} parsed — no pagination token found`,
      )
    } else {
      const seen = new Set(auctions.map((a) => a.externalId))
      try {
        for (let start = PAGE_HITS; start < totalReported; start += PAGE_HITS) {
          const pageHtml = await fetchListHtml(buildPageUrl(token, start), provincia)
          const page = parseListingHtml(pageHtml, provincia, PLATFORM_ID)
          const fresh = page.auctions.filter((a) => !seen.has(a.externalId))
          // BOE clamps an out-of-range start to the last valid page instead
          // of returning an empty one, and an expired token falls back to the
          // bare search form — either way, no new ids means we're done.
          if (fresh.length === 0) break
          for (const a of fresh) {
            seen.add(a.externalId)
            auctions.push(a)
          }
        }
        // The defensive break above ends paging silently — surface a partial
        // result (truncated token, expired session, shifted result set) so it
        // shows up in production telemetry like the old pagination-NYI warning.
        if (auctions.length < totalReported) {
          console.warn(
            `[boe] provincia ${provincia}: pagination ended early with ${auctions.length}/${totalReported} results`,
          )
        }
      } catch (err) {
        console.warn(
          `[boe] provincia ${provincia}: pagination stopped after ${auctions.length}/${totalReported} results: ${(err as Error).message}`,
        )
      }
    }
  }

  if (enrichDetails && auctions.length > 0) {
    const result = await enrichInBatches(auctions, applyDetail)
    if (result.errors > 0) {
      console.warn(
        `[boe] provincia ${provincia}: enriched ${result.enriched}/${auctions.length}, ${result.errors} detail fetches failed`,
      )
    }
  }

  // A pagination cutoff (captcha/5xx mid-run, expired token, missing token)
  // still returns the pages fetched so far — but that partial list must not
  // be recorded as a successful crawl, or the listings it didn't reach would
  // read as "gone" once a later, complete crawl runs.
  const complete = totalReported == null || auctions.length >= totalReported

  return {
    platform: PLATFORM_ID,
    platformsSucceeded: complete ? [PLATFORM_ID] : [],
    source: BOE_BASE,
    countries: [COUNTRY],
    regions: [ES_REGION_NAMES[provincia] || provincia],
    fetchedAt: new Date().toISOString(),
    totalReported,
    auctions,
  }
}

export const boeCrawler: PlatformCrawler = {
  id: PLATFORM_ID,
  name: 'Portal de Subastas (Agencia Estatal BOE)',
  baseUrl: BOE_BASE,
  country: COUNTRY,
  regions: ES_REGIONS,
  crawl,
  enrichOne,
  fetchResult,
  // About 160 requests in a row have drawn a CAPTCHA, which stops crawling too.
  resultsPerRun: 40,
}
