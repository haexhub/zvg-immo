import { load } from 'cheerio'
import type { Attachment, Auction } from '~/types/auction'
import { parseAreaValue } from '~/server/utils/extract/sizes'

// "DIIA" lots (house prefix I) are only listed on dga-ag.de; their detail link
// bridges to diia.de, which has its own page structure.

export const DIIA_BASE_URL = 'https://www.diia.de'

const DESCRIPTION_FIELDS: [id: string, label: string | null][] = [
  ['summary', null],
  ['constructYear', 'Baujahr'],
  ['realtySize', 'Grundstücksgröße'],
  ['habitableSurface', 'Wohnfläche'],
  ['estatesRegister', 'Grundbuch'],
  ['energyPerformanceCertificate', 'Energieausweis'],
]

function absoluteUrl(path: string): string {
  return new URL(path, `${DIIA_BASE_URL}/`).href
}

export function applyDiiaDetail(auction: Auction, html: string): void {
  const $ = load(html)
  $('br').replaceWith('\n')
  const value = (id: string): string =>
    $(`[data-test-id="value_${id}"]`)
      .first()
      .text()
      .replace(/[^\S\n]+/g, ' ')
      .replace(/\s*\n\s*/g, '\n')
      .trim()

  const title = value('estateTitle')
  if (title) auction.title = title
  const sharedOwnership = /Miteigentum|\bMEA\b|Teileigentum|Eigentumswohnung|\d\/\d+[- ]Anteil/i.test(auction.title ?? '')
  const description = DESCRIPTION_FIELDS.map(([id, label]) => {
    // The parcel of a co-owned lot is not this lot's land.
    const text = sharedOwnership && id === 'realtySize' ? '' : value(id)
    return text && label ? `${label}: ${text}` : text
  })
    .filter(Boolean)
    .join('\n')
  if (description) auction.description = description

  const land = parseAreaValue(value('realtySize'))
  if (land && !sharedOwnership) auction.sourceLandAreaSqm = land
  const living = parseAreaValue(value('habitableSurface'))
  if (living) auction.sourceLivingAreaSqm = living

  const photoUrls = [
    ...new Set(
      $('li.swiper-slide[data-src*="picture_upload"]')
        .map((_i, el) => absoluteUrl($(el).attr('data-src')!))
        .get(),
    ),
  ]
  if (photoUrls.length > 0) {
    auction.photoUrls = photoUrls
    auction.photoCount = photoUrls.length
    auction.thumbnailUrl = auction.thumbnailUrl ?? photoUrls[0]!
  }

  // End of online bidding, German wall-clock time.
  const end = html.match(/moment\('(\d{4})-(\d{2})-(\d{2}) (\d{2}:\d{2}):\d{2}'\)/)
  if (end) {
    const [, year, month, day, time] = end
    auction.auctionDateIso = `${year}-${month}-${day}T${time}:00.000Z`
    auction.auctionDateText = `${day}.${month}.${year} ${time} Uhr`
  }

  const attachments: Attachment[] = []
  $('a[href*="pdf=objectDocument"]').each((i, el) => {
    const url = absoluteUrl($(el).attr('href')!)
    attachments.push({
      kind: 'other',
      label: $(el).text().trim() || 'Dokument',
      filename: new URL(url).searchParams.get('file') ?? `${auction.externalId}-${i + 1}.pdf`,
      sizeBytes: null,
      fileId: `${auction.externalId}-${i + 1}`,
      proxyUrl: url,
    })
  })
  if (attachments.length > 0) auction.attachments = attachments
}
