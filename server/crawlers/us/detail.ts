import { load, type CheerioAPI } from 'cheerio'
import type { Attachment, Auction } from '~/types/auction'
import { archiveDetailCapture } from '~/server/utils/fetch-archive'
import { classifyAttachment } from '~/server/utils/classify-attachment'
import { UA, US_BASE } from './constants'

const REQUEST_GAP_MS = 800
let queue: Promise<unknown> = Promise.resolve()

/** The site throttles eager clients, and enrichOne is called concurrently. */
export function spacedFetch(url: string): Promise<Response> {
  const run = queue.then(async () => {
    await new Promise((resolve) => setTimeout(resolve, REQUEST_GAP_MS))
    return fetch(url, {
      headers: { Accept: 'text/html', 'Accept-Language': 'en-US,en;q=0.9', 'User-Agent': UA },
      signal: AbortSignal.timeout(20_000),
    })
  })
  queue = run.catch(() => undefined)
  return run
}

function clean(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/** Values of every "Item Specifics" row carrying this label. */
function specs($: CheerioAPI, label: string): string[] {
  return $('.item-specifics-table tr')
    .filter((_i, tr) => clean($(tr).children('td').first().text()) === label)
    .map((_i, tr) => {
      const cell = $(tr).children('td').eq(1)
      cell.find('br').replaceWith(', ')
      return clean(cell.text())
    })
    .get()
    .filter(Boolean)
}

export interface DetailInfo {
  address: string | null
  appraisedValue: number | null
  propertyDescription: string | null
  legalDescription: string | null
  photoUrls: string[]
  documents: Attachment[]
}

export function parseDetail(html: string): DetailInfo {
  const $ = load(html)

  // Only the parcel block's address carries city, state and ZIP.
  const address = specs($, 'Address').find((a) => /\b[A-Z]{2},? \d{5}\b/.test(a)) ?? null
  const appraised = Number(specs($, 'Appraised Value')[0]?.replace(/[$,]/g, ''))

  // Gallery only: the headline image (#mainImage) is usually the sheriff's badge.
  const photoUrls = [...new Set(
    $('.duediligence-gallery figure > a[href]')
      .map((_i, a) => $(a).attr('href')!)
      .get()
      .filter((href) => /\.(?:jpe?g|png|gif|webp)$/i.test(href)),
  )]

  const documents: Attachment[] = []
  $('a[href*="/duediligence/"]').each((_i, a) => {
    const url = $(a).attr('href')!
    if (!/\.pdf$/i.test(url) || documents.some((d) => d.proxyUrl === url)) return
    const label = clean($(a).text()).replace(/ \[PDF\]$/i, '') || 'Due diligence'
    documents.push({
      kind: classifyAttachment(label, url),
      label,
      filename: /\.pdf$/i.test(label) ? label : `${label}.pdf`,
      sizeBytes: null,
      fileId: url,
      proxyUrl: url,
    })
  })

  return {
    address,
    appraisedValue: Number.isFinite(appraised) && appraised > 0 ? appraised : null,
    propertyDescription: specs($, 'Property Description')[0] ?? null,
    legalDescription: specs($, 'Legal Description')[0] ?? null,
    photoUrls,
    documents,
  }
}

export function applyDetail(auction: Auction, info: DetailInfo): void {
  if (info.address) auction.address = info.address
  if (info.appraisedValue != null) {
    auction.marketValue = info.appraisedValue
    auction.currency = 'USD'
    auction.marketValueText = `Appraised value $${info.appraisedValue.toLocaleString('en-US')}`
  }
  // Some sellers put the case caption here; that says nothing about the property.
  const extra = [
    ['Property description', info.propertyDescription],
    ['Legal description', info.legalDescription],
  ]
    .filter(([, v]) => v && !/ vs\.? /i.test(v) && !auction.description?.includes(v))
    .map(([label, v]) => `${label}: ${v}`)
  if (extra.length > 0) auction.description = [auction.description, ...extra].filter(Boolean).join('\n')

  const known = new Set(auction.attachments.map((a) => a.proxyUrl))
  auction.attachments = [...auction.attachments, ...info.documents.filter((d) => !known.has(d.proxyUrl))]
  const headline = info.documents.find((d) => d.kind === 'appraisal') ?? info.documents[0]
  if (headline) {
    auction.pdfUrl = headline.proxyUrl
    auction.pdfUrlUpstream = headline.proxyUrl
  }
  if (info.photoUrls.length > 0) {
    auction.photoUrls = info.photoUrls
    auction.photoCount = info.photoUrls.length
    auction.thumbnailUrl = info.photoUrls[0]!
  }
}

export async function enrichOne(auction: Auction): Promise<void> {
  // /auction/<id> only redirects here.
  const url = `${US_BASE}/auction/index/${encodeURIComponent(auction.externalId)}`
  const res = await spacedFetch(url)
  if (!res.ok) throw new Error(`bid4assets.com detail: HTTP ${res.status}`)
  const html = await res.text()
  await archiveDetailCapture(Buffer.from(html, 'utf8'), {
    platform: auction.platform,
    country: auction.country,
    region: auction.region,
    externalId: auction.externalId,
    caseNumber: auction.caseNumber,
    authority: auction.authority,
  }, url, new Date().toISOString())
  applyDetail(auction, parseDetail(html))
}
