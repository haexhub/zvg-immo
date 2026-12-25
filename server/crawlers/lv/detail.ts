import { load } from 'cheerio'
import type { Attachment, Auction } from '~/types/auction'
import { archiveDetailCapture } from '~/server/utils/fetch-archive'
import type { DocumentIdentity } from '~/server/utils/raw-archive'
import { UA } from './constants'
import { clean, parseLvPrice } from './text'
import { classifyAttachment } from '~/server/utils/classify-attachment'

export interface LvDetail {
  /** Full-size gallery photos (img.photo, /attachments/<auction>/<file>/…). */
  photoUrls: string[]
  /** The valuation report plus the sale rules, plans and other files. */
  documents: Attachment[]
  /** "Nodrošinājuma maksa" (security deposit) in EUR. */
  deposit: number | null
  kadastraNumurs: string | null
  /** "Domājamās daļas no īpašuma", e.g. "1/1". */
  domajamasDalas: string | null
  lat: number | null
  lng: number | null
  /** Guard against non-detail responses (e.g. a session redirect to the
   *  list): the real page always carries the object-info block. */
  hasContent: boolean
}

export function parseDetailPage(html: string): LvDetail {
  const $ = load(html)

  const photoUrls = [
    ...new Set(
      $('img.photo')
        .map((_, el) => $(el).attr('src'))
        .get()
        .filter(
          (src): src is string =>
            !!src && src.includes('/attachments/') && !src.includes('/gallery-thumbnail/'),
        ),
    ),
  ]

  const documents = new Map<string, Attachment>()
  $('.valuation-file a, .document-file a').each((_, el) => {
    const href = $(el).attr('href')
    if (!href) return
    // Some hrefs carry raw spaces, which fetch() rejects.
    const url = href.includes('%') ? href : encodeURI(href)
    const fileId = href.match(/attachments\/[a-f0-9-]{36}\/([a-f0-9-]{36})\//)?.[1] ?? href
    const isValuation = $(el).parent().hasClass('valuation-file')
    const filename = clean($(el).attr('title')) ?? decodeURIComponent(url.split('/').pop()!)
    const kind = isValuation || /v[eē]rt[eē]j/i.test(filename) ? 'appraisal' : classifyAttachment(filename)
    documents.set(fileId, {
      kind,
      label: isValuation ? 'Īpašuma novērtējums' : filename,
      filename,
      sizeBytes: null,
      fileId,
      proxyUrl: url,
    })
  })

  const depositRow = $('.info-row').filter((_, el) => /Nodrošinājuma maksa/.test($(el).text())).first()

  // Several sidebar fields carry .object-data too — the cadastre block is the
  // one whose text contains the label.
  let kadastraNumurs: string | null = null
  let domajamasDalas: string | null = null
  $('.object-data').each((_, el) => {
    const text = clean($(el).text()) ?? ''
    if (kadastraNumurs == null && /Kadastra numurs/i.test(text)) {
      kadastraNumurs =
        clean($(el).find('a').first().text()) ??
        clean(text.match(/Kadastra numurs\s*:?\s*([\d\s]{5,})/)?.[1])
    }
    if (domajamasDalas == null) {
      domajamasDalas = text.match(/Domājamās daļas no īpašuma:\s*(\S+)/)?.[1] ?? null
    }
  })

  const $map = $('.announcement-coordinates i').first()
  const lat = parseFloat($map.attr('data-lat') ?? '')
  const lng = parseFloat($map.attr('data-long') ?? '')

  return {
    photoUrls,
    documents: [...documents.values()],
    deposit: parseLvPrice(depositRow.find('.info-value').text()),
    kadastraNumurs,
    domajamasDalas,
    lat: Number.isFinite(lat) ? lat : null,
    lng: Number.isFinite(lng) ? lng : null,
    hasContent: $('.object-info').length > 0 || $('.auction-main-text').length > 0,
  }
}

export async function enrichOne(auction: Auction): Promise<void> {
  if (!auction.detailUrlUpstream) return
  const res = await fetch(auction.detailUrlUpstream, {
    headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'lv,en;q=0.9' },
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) throw new Error(`izsoles.ta.gov.lv detail: HTTP ${res.status}`)
  const html = await res.text()
  // Archived unconditionally, independent of the gutachten PDF (only
  // sometimes published, and never covers the cadastre/coordinates below) —
  // the HTML is the sole source for those regardless of PDF presence.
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
  const d = parseDetailPage(html)
  // Unlike the filtered list, /izsole/<uuid> is served without a session —
  // but if the portal ever answers with a non-detail page (redirect to the
  // search form, maintenance page), throw so the enrich task retries later.
  if (!d.hasContent) throw new Error('izsoles.ta.gov.lv detail: unexpected page without auction content')

  if (d.photoUrls.length > 0) {
    auction.photoUrls = d.photoUrls
    auction.photoCount = d.photoUrls.length
  }

  const known = new Set(auction.attachments.map((a) => a.fileId))
  auction.attachments.push(...d.documents.filter((doc) => !known.has(doc.fileId)))
  if (d.deposit != null) auction.sourceSecurityDeposit = d.deposit

  // The notice does not always say that only a share is sold.
  const share = d.domajamasDalas?.match(/^(\d+)\/(\d+)$/)
  if (share && share[1] !== share[2] && Number(share[2]) <= 100) {
    auction.sourceLivingAreaSqm = null
    auction.sourceLandAreaSqm = null
    auction.sourceRooms = null
  }

  const lines: string[] = []
  if (d.kadastraNumurs) lines.push(`Kadastra numurs: ${d.kadastraNumurs}`)
  if (d.domajamasDalas) lines.push(`Domājamās daļas no īpašuma: ${d.domajamasDalas}`)
  if (lines.length > 0) {
    // Enrich the notice text from the list crawl — never replace it. Skip
    // lines already present so reruns don't stack duplicate cadastral blocks.
    const missing = lines.filter((line) => !auction.description?.includes(line))
    if (missing.length > 0) {
      auction.description = [auction.description, missing.join('\n')].filter(Boolean).join('\n\n')
    }
  }

  if (d.lat != null && d.lng != null) {
    auction.lat = d.lat
    auction.lng = d.lng
  }
}
