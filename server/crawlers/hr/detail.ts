import { load } from 'cheerio'
import type { Auction } from '~/types/auction'
import { COUNTRY_BOUNDS } from '~/lib/country-bounds'
import { COUNTRY, HR_BASE } from './constants'
import { fetchHr } from './fetch'

interface SaleObject {
  kind: string
  area: number | null
  settlement: string
  street: string
  share: boolean
  county: string
  municipality: string
  point: { lat: number; lng: number } | null
}

/** Kinds whose area is floor space. Every other row is a parcel (a house row
 *  states its footprint). */
const DWELLING = /^(?:stan|apartman)$/i
const NOT_LAND = /^(?:stan|apartman|poslovni prostor|garaža|garažno mjesto|parkirališno mjesto|podrum|spremište|skladište)$/i
/** Which row names the auction when it sells several things. */
const HEADLINE = [/^kuća/i, /^(?:stan|apartman)$/i, /^stamben.*zgrada/i, /^poslovn/i, /zgrada/i, /^garaž/i]

/** "1.121,50 m2" → 1121.5 */
function area(raw: string): number | null {
  const n = Number.parseFloat(raw.replace(/m2.*$/i, '').replaceAll('.', '').replace(',', '.'))
  return Number.isFinite(n) && n > 0 ? n : null
}

/** A street cell that names no street: a dash or a parcel number. */
const NO_STREET = /^(?:-+$|k\.?\s?č)/i

function point(latitude = '', longitude = ''): SaleObject['point'] {
  const lat = Number(latitude)
  const lng = Number(longitude)
  const [[south, west], [north, east]] = COUNTRY_BOUNDS[COUNTRY]!
  return lat >= south && lat <= north && lng >= west && lng <= east ? { lat, lng } : null
}

function address({ street, settlement, municipality, county }: SaleObject): string | null {
  const place = [
    NO_STREET.test(street) ? '' : street,
    settlement,
    municipality,
    // The capital is its own county.
    county && county !== 'Grad Zagreb' ? `${county.replace(/\s+županija$/i, '')} županija` : county,
  ]
  return [...new Set(place.filter(Boolean))].join(', ') || null
}

/** Only Fina Licitator lots come with a gallery. */
function photos(html: string): string[] {
  const $ = load(html)
  return $('a.open_fancybox[href^="slika/"]').toArray().map((a) => `${HR_BASE}/predmet_prodaje/${$(a).attr('href')}`)
}

function parseObjects(html: string): SaleObject[] {
  const $ = load(html)
  return $('#nekretnineDetaljiTablica tbody tr').toArray().map((tr) => {
    const cells = $(tr).children('td').toArray().map((td) => $(td).text().replace(/\s+/g, ' ').trim())
    return {
      kind: cells[1] ?? '',
      area: area(cells[3] ?? ''),
      settlement: cells[4] ?? '',
      street: cells[5] ?? '',
      share: cells[6] === 'Da',
      county: cells[9] ?? '',
      municipality: cells[10] ?? '',
      point: point(cells[12], cells[13]),
    }
  }).filter((object) => object.kind)
}

function sum(objects: readonly SaleObject[]): number | null {
  const total = objects.reduce((acc, object) => acc + (object.area ?? 0), 0)
  return total > 0 ? Math.round(total * 100) / 100 : null
}

export function applyHrDetail(auction: Auction, html: string): void {
  const objects = parseObjects(html)
  if (objects.length === 0) throw new Error('ponip.fina.hr detail: not a lot page')
  const main = HEADLINE.map((re) => objects.find((o) => re.test(o.kind))).find(Boolean) ?? objects[0]!
  auction.title = main.kind.charAt(0).toUpperCase() + main.kind.slice(1)
  auction.address = address(main)
  const located = main.point ?? objects.find((o) => o.point)?.point
  if (located) Object.assign(auction, located)
  // The table states whole areas even when only a share of them is sold.
  const whole = !objects.some((o) => o.share)
  auction.sourceLandAreaSqm = whole ? sum(objects.filter((o) => !NOT_LAND.test(o.kind))) : null
  auction.sourceLivingAreaSqm = whole ? sum(objects.filter((o) => DWELLING.test(o.kind))) : null
  const gallery = photos(html)
  if (gallery.length > 0) auction.photoUrls = gallery
}

export async function enrichOne(auction: Auction): Promise<void> {
  if (!auction.detailUrlUpstream) return
  applyHrDetail(auction, await fetchHr(auction.detailUrlUpstream))
}
