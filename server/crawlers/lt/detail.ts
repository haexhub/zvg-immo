import { load, type Cheerio, type CheerioAPI } from 'cheerio'
import type { AnyNode } from 'domhandler'
import type { Auction } from '~/types/auction'
import { archiveDetailCapture } from '~/server/utils/fetch-archive'
import type { DocumentIdentity } from '~/server/utils/raw-archive'
import { LT_BASE, UA } from './constants'
import { clean, parseLtArea, parseLtPrice } from './text'
import { classifyAttachment } from '~/server/utils/classify-attachment'

/** One asset of the lot. A lot can hold several (house, plot, shed), each in
 *  its own div.product_desc with a "Parduodamas turtas: <kind>" heading. */
export interface LtAsset {
  /** e.g. "Butas", "Gyvenamas namas", "Žemės sklypas". */
  kind: string
  /** "Turto potipis:", e.g. "Sklypai" or "Patalpos/Butai". */
  potipis: string
  /** "Parduodama turto dalis:" is 1/1 (or not stated). */
  wholeOwnership: boolean
  totalSqm: number | null
  /** "Parduodamo turto dalies plotas:", the area of the share being sold. */
  shareSqm: number | null
  rooms: number | null
  address: string | null
  text: string | null
}

export interface LtDetail {
  assets: LtAsset[]
  /** "Apie objektą:" free text covering the whole lot. */
  about: string | null
  /** "Garantinis įnašas:" in EUR. */
  deposit: number | null
  documents: { fileId: string; filename: string; url: string }[]
  /** Real gallery photos (a.fancybox-gallery). Map placeholder renders
   *  (map/photo.jpg, a.fancybox-map) are excluded. */
  photoUrls: string[]
}

/** Rich-text value → plain lines. */
function multiline($: CheerioAPI, el: Cheerio<AnyNode>): string | null {
  const copy = el.clone()
  copy.find('br').replaceWith('\n')
  copy.find('p, li, div').each((_, block) => {
    $(block).append('\n')
  })
  const text = copy
    .text()
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
  return text || null
}

/** Detail rows are <li><span class="left">Label:</span><span class="right">value</span></li>. */
function row($: CheerioAPI, scope: Cheerio<AnyNode>, label: string): Cheerio<AnyNode> {
  return scope
    .find('li > span.left')
    .filter((_, el) => clean($(el).text()).startsWith(label))
    .first()
    .siblings('.right')
}

function parseAsset($: CheerioAPI, el: Cheerio<AnyNode>): LtAsset {
  const value = (label: string) => clean(row($, el, label).text())
  const share = value('Parduodama turto dalis').match(/^(\d+)\s*\/\s*(\d+)$/)
  const rooms = Number(value('Kambarių/patalpų skaičius'))
  return {
    kind: clean(el.find('h2').first().text()).replace(/^Parduodamas turtas:\s*/, ''),
    potipis: value('Turto potipis'),
    wholeOwnership: !share || share[1] === share[2],
    totalSqm: parseLtArea(value('Bendras turto plotas')),
    shareSqm: parseLtArea(value('Parduodamo turto dalies plotas')),
    rooms: Number.isInteger(rooms) && rooms > 0 ? rooms : null,
    address: value('Adresas') || null,
    text: multiline($, row($, el, 'Aprašymas')),
  }
}

export function parseDetailPage(html: string): LtDetail {
  const $ = load(html)

  const documents = $('a.file-viewer-link')
    .map((_, a) => {
      const href = $(a).attr('href') ?? ''
      const fileId = href.match(/auctionFiles\/(\d+)/)?.[1]
      if (!fileId) return null
      const filename = clean($(a).attr('title') ?? $(a).text()) || `${fileId}.pdf`
      return { fileId, filename, url: `${LT_BASE}${href}` }
    })
    .get()

  const photoUrls: string[] = []
  $('a.fancybox-gallery').each((_, a) => {
    const href = $(a).attr('href')
    if (!href || href.includes('map/photo.jpg')) return
    photoUrls.push(href.startsWith('http') ? href : `${LT_BASE}${href}`)
  })

  return {
    assets: $('.product_desc')
      .map((_, el) => parseAsset($, $(el)))
      .get(),
    about: multiline($, row($, $.root(), 'Apie objektą')),
    deposit: parseLtPrice(row($, $.root(), 'Garantinis įnašas').first().text()),
    documents,
    photoUrls: [...new Set(photoUrls)],
  }
}

const isPlot = (a: LtAsset) => a.potipis === 'Sklypai'
/** Flats, houses and premises; garages, sheds and other outbuildings are not. */
const isDwellingOrPremises = (a: LtAsset) =>
  a.potipis === 'Patalpos/Butai'
    ? !/garaž|rūs|sandėl/i.test(a.kind)
    : a.potipis === 'Pastatai' && /gyvenam|sodo (nam|pastat)|kotedž|butas/i.test(a.kind)

function sum(values: (number | null)[]): number | null {
  const known = values.filter((v): v is number => v != null)
  return known.length ? Math.round(known.reduce((a, b) => a + b, 0) * 100) / 100 : null
}

export function ltFacts(assets: LtAsset[]) {
  // A plot share is sold as its stated share area; a share of a building or
  // flat has no floor area of its own, so it stays empty.
  const land = sum(assets.filter(isPlot).map((a) => a.shareSqm ?? (a.wholeOwnership ? a.totalSqm : null)))
  const dwellings = assets.filter(isDwellingOrPremises)
  const whole = dwellings.length > 0 && dwellings.every((a) => a.wholeOwnership)
  return {
    landAreaSqm: land,
    livingAreaSqm: whole ? sum(dwellings.map((a) => a.totalSqm)) : null,
    rooms: whole && dwellings.length === 1 ? dwellings[0]!.rooms : null,
  }
}

function description(detail: LtDetail): string | null {
  const blocks = detail.assets.map((a) => {
    const share = a.wholeOwnership ? '' : ' (dalis)'
    const area = a.shareSqm ?? a.totalSqm
    const head = [a.kind + share, area != null ? `${area.toLocaleString('lt-LT')} kv. m` : null]
      .filter(Boolean)
      .join(', ')
    return [head, a.text].filter(Boolean).join('\n')
  })
  return [detail.about, ...blocks].filter(Boolean).join('\n\n') || null
}

export async function enrichOne(auction: Auction): Promise<void> {
  if (!auction.detailUrlUpstream) return
  const res = await fetch(auction.detailUrlUpstream, {
    headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'lt,en;q=0.9' },
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) throw new Error(`eaukcionai.lt detail: HTTP ${res.status}`)
  const html = await res.text()
  await archiveDetailCapture(
    Buffer.from(html, 'utf8'),
    {
      platform: auction.platform,
      country: auction.country,
      region: auction.region,
      externalId: auction.externalId,
      caseNumber: auction.caseNumber,
      authority: auction.authority,
    } satisfies DocumentIdentity,
    auction.detailUrlUpstream,
    new Date().toISOString(),
  )
  const detail = parseDetailPage(html)

  auction.description = description(detail) ?? auction.description
  auction.address = detail.assets[0]?.address ?? auction.address

  const facts = ltFacts(detail.assets)
  auction.sourceLandAreaSqm = facts.landAreaSqm
  auction.sourceLivingAreaSqm = facts.livingAreaSqm
  auction.sourceRooms = facts.rooms
  if (detail.deposit != null) auction.sourceSecurityDeposit = detail.deposit

  auction.attachments = detail.documents.map((d) => ({
    kind: classifyAttachment(d.filename),
    label: d.filename,
    filename: d.filename,
    sizeBytes: null,
    fileId: d.fileId,
    proxyUrl: d.url,
  }))

  if (detail.photoUrls.length > 0) {
    auction.photoUrls = detail.photoUrls
    auction.photoCount = detail.photoUrls.length
  }
}
