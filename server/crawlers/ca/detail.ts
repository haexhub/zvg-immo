import { load } from 'cheerio'
import type { Auction } from '~/types/auction'
import { parseAcres, parseCadAmount } from './list'

export interface PropertyDetail {
  /** The facts grid; empty on members-only listings. */
  facts: Record<string, string>
  photoUrls: string[]
  closingTime: string | null
}

export function parsePropertyPage(html: string): PropertyDetail {
  const $ = load(html)

  const facts: Record<string, string> = {}
  $('.facts-grid .fact').each((_i, el) => {
    const label = $(el).find('dt').text().trim()
    const value = $(el).find('dd').text().replace(/\s+/g, ' ').trim()
    if (label && value && !value.includes('••')) facts[label] = value
  })

  const gallery = $('[data-prop-gallery]').attr('data-prop-gallery')
  const photoUrls = gallery ? [...new Set(JSON.parse(gallery) as string[])] : []

  // "Closes Jan 20, 2027, 3:00 PM ET"
  const time = $('.prop__meta').text().match(/Closes [^\n]*?(\d{1,2}):(\d{2}) ([AP])M/)
  const closingTime = time
    ? `${String((Number(time[1]) % 12) + (time[3] === 'P' ? 12 : 0)).padStart(2, '0')}:${time[2]}`
    : null

  return { facts, photoUrls, closingTime }
}

/** Facts without a field of their own, appended to the description. */
const DESCRIBED = [
  'Property type',
  'Land size',
  'Legal description',
  'PIN',
  'Roll #',
  'Annual taxes',
  'House on property',
  'Road accessibility',
  'Zoning',
]

export function applyDetail(auction: Auction, detail: PropertyDetail): void {
  const assessed = parseCadAmount(detail.facts['Assessed value'])
  if (assessed != null) {
    auction.marketValue = assessed
    auction.currency = 'CAD'
    auction.marketValueText = `${assessed.toLocaleString('de-DE')} CAD (Assessed Value)`
  }
  const land = parseAcres(detail.facts['Land size'])
  if (land != null) auction.sourceLandAreaSqm = land
  if (detail.photoUrls.length > 0) {
    auction.photoUrls = detail.photoUrls
    auction.photoCount = detail.photoUrls.length
    auction.thumbnailUrl = detail.photoUrls[0]!
  }
  if (detail.closingTime && auction.auctionDateIso) {
    const day = auction.auctionDateIso.slice(0, 10)
    auction.auctionDateIso = `${day}T${detail.closingTime}:00`
    auction.auctionDateText = `${day.split('-').reverse().join('.')}, ${detail.closingTime} Uhr`
  }
  const lines = DESCRIBED.filter((label) => detail.facts[label])
    .map((label) => `${label}: ${detail.facts[label]}`)
    .filter((line) => !auction.description?.includes(line))
  if (lines.length > 0) auction.description = [auction.description, ...lines].filter(Boolean).join('\n')
}
