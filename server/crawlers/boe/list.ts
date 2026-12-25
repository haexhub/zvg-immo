import { load } from 'cheerio'
import type { Auction } from '~/types/auction'
import { BOE_BASE, COUNTRY, ES_REGION_NAMES } from './constants'
import { clean, parseSpanishDateTime } from './text'

export interface ParseResult {
  totalReported: number | null
  auctions: Auction[]
}

/** 500 hits/page is the largest the search form allows in the dropdown. */
export const PAGE_HITS = 500

/**
 * Builds a GET-style search URL for one provincia. Only the filters we
 * actually need are included — empty `campo[]/dato[]` pairs trigger the
 * "Se ha producido un error en la búsqueda" page on POST submits.
 *
 * The estado filter is required: dropping it makes BOE return an empty
 * result set even though the same query with `estado=EJ` returns dozens of
 * active auctions. EJ ("ejecutándose") covers all currently-running
 * auctions, which is the analogue of the active ZVG appointments.
 */
export function buildSearchUrl(provincia: string): string {
  const params = new URLSearchParams()
  params.append('campo[2]', 'SUBASTA.ESTADO.CODIGO')
  params.append('dato[2]', 'EJ')
  params.append('campo[3]', 'BIEN.TIPO')
  params.append('dato[3]', 'I')
  params.append('campo[8]', 'BIEN.COD_PROVINCIA')
  params.append('dato[8]', provincia)
  params.append('page_hits', String(PAGE_HITS))
  params.append('sort_field[0]', 'SUBASTA.FECHA_FIN')
  params.append('sort_order[0]', 'desc')
  params.append('accion', 'Buscar')
  return `${BOE_BASE}/subastas_ava.php?${params.toString()}`
}

/**
 * Every results page embeds a server-side search-session token: the
 * pagination/tab links carry `id_busqueda=<token>-<start>-<pageHits>` and the
 * per-result detail links carry the same token as `idBus=<token>`. Requesting
 * `subastas_ava.php?accion=Mas&id_busqueda=<token>-<start>-<pageHits>`
 * returns the corresponding follow-up page of the same result set.
 * (URL shape taken from archived BOE result pages — live verification is
 * blocked by the BOE captcha; the caller must stop paging defensively when a
 * page yields no new ids.)
 */
export function extractBusquedaToken(html: string): string | null {
  // The token alphabet is base64-ish (incl. ',' padding and %-escapes) and
  // never contains '-', so the trailing `-<start>-<hits>` is unambiguous.
  const m =
    html.match(/id_busqueda=([A-Za-z0-9_%+/=,]+)-\d+-\d+/) ??
    html.match(/idBus=([A-Za-z0-9_%+/=,]+)/)
  return m?.[1] ?? null
}

/** URL of the follow-up results page starting at offset `start`. The token is
 *  kept exactly as found in the page's own links (already URL-encoded). */
export function buildPageUrl(token: string, start: number): string {
  return `${BOE_BASE}/subastas_ava.php?accion=Mas&id_busqueda=${token}-${start}-${PAGE_HITS}`
}

/**
 * Parses one BOE search-result page. Each `<li class="resultado-busqueda">`
 * carries the listing summary; we extract the id, gestora (authority),
 * estado, conclusion date and the description+address blob. Verkehrswert
 * (tasación) is not in the listing and stays null until detail enrichment.
 */
export function parseListingHtml(
  html: string,
  provincia: string,
  platformId: string,
): ParseResult {
  const $ = load(html)
  const auctions: Auction[] = []
  const provinciaName = ES_REGION_NAMES[provincia] || provincia

  // "Resultados 1 a 77 de 77" — pull the total if present.
  const totalMatch = html.match(/Resultados[\s\S]{0,80}?de\s+(\d+)/i)
  const totalReported = totalMatch?.[1] ? parseInt(totalMatch[1], 10) : null

  $('li.resultado-busqueda').each((_i, el) => {
    const $el = $(el)
    const idMatch = $el.find('h3').first().text().match(/SUB-[A-Z]+-\d{4}-[A-Z0-9]+/)
    if (!idMatch) return
    const idSub = idMatch[0]

    const gestora = clean($el.find('h4').first().text())

    // Paragraphs: judicial auctions open with "Expediente: …", then
    // "Estado: … - [Conclusión prevista: …]", then the description; tax
    // agency auctions omit the first one.
    const ps = $el.find('> p').toArray().map((p) => clean($(p).text()))
    const estadoAt = ps.findIndex((p) => p.startsWith('Estado:'))
    const estadoLine = ps[estadoAt] ?? ''
    const descLine = estadoAt >= 0 ? (ps[estadoAt + 1] ?? '') : ''

    // Extract estado code (e.g. "Celebrándose" → EJ). The HTML doesn't carry
    // the code directly, so we match on the localised label.
    const cancelled = /(?:cancelada|suspendida|finalizada)/i.test(estadoLine)

    // "Conclusión prevista: 25/05/2026 a las 18:00:00"
    const terminMatch = estadoLine.match(/Conclusión[^:]*:\s*([^\]]+)/i)
    const auctionDateText = terminMatch?.[1]?.trim() ?? null
    const auctionDateIso = auctionDateText ? parseSpanishDateTime(auctionDateText) : null

    // Estado prefix before the bracket: "Estado: Celebrándose" → "Celebrándose"
    const estadoMatch = estadoLine.match(/Estado:\s*([^\-\[]+)/i)
    const estadoLabel = estadoMatch?.[1]?.trim() ?? null

    // Description and address are merged in the listing. Take the whole
    // string as `title` for now and let detail enrichment split it later.
    const title = descLine || null

    // Best-effort address: trailing fragment that starts with a 5-digit CP.
    let address: string | null = null
    if (descLine) {
      const cp = descLine.match(/(\d{5}\s+[^,]+?)(?:\s*\(|$)/)
      if (cp?.[1]) address = `${cp[1].trim()}, España`
    }

    const detailUrlUpstream = `${BOE_BASE}/detalleSubasta.php?idSub=${encodeURIComponent(idSub)}`

    auctions.push({
      platform: platformId,
      country: COUNTRY,
      region: provinciaName,
      externalId: idSub,
      caseNumber: idSub,
      authority: gestora || estadoLabel || '',
      title,
      address,
      marketValueEur: null,
      marketValueText: null,
      auctionDateIso,
      auctionDateText,
      cancelled,
      sourceUpdatedIso: null,
      pdfUrl: null,
      detailUrl: detailUrlUpstream, // BOE detail pages need no special Referer.
      pdfUrlUpstream: null,
      detailUrlUpstream,
      attachments: [],
      description: null,
      photoCount: 0,
      thumbnailUrl: null,
    })
  })

  // Deduplicate by id (defensive — listings sometimes repeat lots).
  const seen = new Set<string>()
  const unique = auctions.filter((a) => {
    if (seen.has(a.externalId)) return false
    seen.add(a.externalId)
    return true
  })

  return { totalReported, auctions: unique }
}

