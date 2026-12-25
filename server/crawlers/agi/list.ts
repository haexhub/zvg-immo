import type { Auction } from '~/types/auction'
import { AGI_BASE, AGI_API_BASE, UA, ID_GENERE_IMMOBILI, DETAIL_BATCH_SIZE } from './constants'
import { cleanTipologia, pickTerminIso, formatTerminText } from './text'

interface MapEntry {
  idLotto: number
  dataUltimoAggiornamento: string | null
  latitudine: number | null
  longitudine: number | null
  /** false when the portal could not geolocate the lot — latitudine/longitudine
   *  then hold an untrustworthy fallback (e.g. comune centroid), so coordinates
   *  are only used when this is true. */
  geolocalizzato: boolean
}

interface Esito {
  ID: number
  Sigla: string | null
}

export interface DetailEntry {
  idLotto: number
  ruolo: string | null
  tribunale: string | null
  tipologia: string | null
  indirizzo: string | null
  comune: string | null
  provincia: string | null
  prezzoBase: number | null
  dataVendita: string | null
  dataFineGara: string | null
  dataUdienza: string | null
  descrizione: string | null
  urlPhoto: string | null
  urlSchedaDettagliata: string | null
  hasFoto: boolean
  esito: Esito
}

/** Establish a session and return a cookie string.
 *  The results page sets the ASP.NET Core session cookie required for API calls. */
export async function fetchSession(): Promise<string> {
  const res = await fetch(`${AGI_BASE}/results`, {
    headers: {
      'User-Agent': UA,
      Accept:
        'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(15_000),
  })
  const setCookieHeader = res.headers.getSetCookie?.() ?? []
  let cookie: string
  if (setCookieHeader.length === 0) {
    const raw = res.headers.get('set-cookie')
    cookie = raw ? (raw.split(';')[0] ?? '') : ''
  } else {
    cookie = setCookieHeader
      .map((c) => c.split(';')[0])
      .filter(Boolean)
      .join('; ')
  }
  if (!cookie) {
    throw new Error('[agi] fetchSession: no Set-Cookie header — session could not be established')
  }
  return cookie
}

/** Fetch all lot IDs + basic map data for the given portal region name. */
export async function fetchMapData(
  portalRegion: string,
  cookies: string,
): Promise<MapEntry[]> {
  const body = JSON.stringify({
    tipoRicerca: 1,
    regione: portalRegion,
    idGenere: ID_GENERE_IMMOBILI,
    storica: false,
    searchOnMap: false,
    idTipologie: [],
    idCategorie: [],
    orderBy: 6,
    noGeo: false,
  })
  const res = await fetch(`${AGI_API_BASE}/search/map`, {
    method: 'POST',
    headers: {
      'User-Agent': UA,
      'Content-Type': 'application/json',
      Cookie: cookies,
      Origin: AGI_BASE,
      Referer: `${AGI_BASE}/results`,
    },
    body,
    signal: AbortSignal.timeout(30_000),
  })
  if (!res.ok) throw new Error(`[agi] search/map HTTP ${res.status}`)
  const data = (await res.json()) as MapEntry[]
  if (!Array.isArray(data)) throw new Error('[agi] search/map: unexpected response shape')
  return data
}

/** Fetch full detail for a batch of lot IDs. */
async function fetchDetailBatch(ids: number[], cookies: string): Promise<DetailEntry[]> {
  const res = await fetch(`${AGI_API_BASE}/search/Data`, {
    method: 'POST',
    headers: {
      'User-Agent': UA,
      'Content-Type': 'application/json',
      Cookie: cookies,
      Origin: AGI_BASE,
      Referer: `${AGI_BASE}/results`,
    },
    body: JSON.stringify(ids),
    signal: AbortSignal.timeout(30_000),
  })
  if (!res.ok) throw new Error(`[agi] search/Data HTTP ${res.status}`)
  const data = (await res.json()) as DetailEntry[]
  if (!Array.isArray(data)) throw new Error('[agi] search/Data: unexpected response shape')
  return data
}

/** Fetch full detail for all lots in batches of DETAIL_BATCH_SIZE. A failed
 *  batch (agi answers 429 under load) is skipped but counted, because its
 *  lots are then missing from the crawl result. */
export async function fetchAllDetails(
  ids: number[],
  cookies: string,
): Promise<{ details: DetailEntry[]; failedBatches: number }> {
  const details: DetailEntry[] = []
  let failedBatches = 0
  for (let i = 0; i < ids.length; i += DETAIL_BATCH_SIZE) {
    const batch = ids.slice(i, i + DETAIL_BATCH_SIZE)
    try {
      const entries = await fetchDetailBatch(batch, cookies)
      details.push(...entries)
    } catch (err) {
      failedBatches++
      console.warn(`[agi] fetchAllDetails: batch ${i}–${i + batch.length - 1} failed, skipping: ${(err as Error).message}`)
    }
  }
  return { details, failedBatches }
}

/** Italian CAP: exactly 5 digits — when present the indirizzo already contains the city. */
const CAP_RE = /\b\d{5}\b/

function buildAddress(
  indirizzo: string | null,
  comune: string | null,
  provincia: string | null,
): string | null {
  if (!indirizzo && !comune) return null
  if (!indirizzo) return provincia ? `${comune} (${provincia})` : comune
  // If indirizzo already contains a CAP or the city name, it is already complete.
  if (CAP_RE.test(indirizzo)) return indirizzo
  if (comune && indirizzo.toLowerCase().includes(comune.toLowerCase())) return indirizzo
  // Append city and province for geocodability.
  const suffix = comune
    ? provincia
      ? `${comune} (${provincia})`
      : comune
    : provincia
      ? `(${provincia})`
      : null
  return suffix ? `${indirizzo}, ${suffix}` : indirizzo
}

/** esito.ID that marks a lot as a still-pending, live auction; every other
 *  esito is a concluded/cancelled outcome and is flagged cancelled (hidden
 *  from the default active view). A missing esito is treated as active.
 *
 *  Verified against ~4200 live lots on 2026-07-06 (search/Data esito.ID →
 *  Descrizione), so the mapping is data-backed rather than guessed:
 *    0  Sconosciuto      → active (shown)          — 77% of active lots
 *    1  Aggiudicata      → cancelled (sold)
 *    2  Non Aggiudicata  → cancelled (not awarded)
 *    3  Rinviata         → cancelled (postponed)
 *    4  Sospesa          → cancelled (suspended)
 *    5  Estinta          → cancelled (extinguished)
 *    8  Deserta          → cancelled (no bids)
 *    10 Revocata         → cancelled (revoked; note Sigla is null here)
 *  Sigla is NOT unique per outcome (NAGG covers 2/3/8, OFF covers 4/5) and is
 *  null for Revocata, so we key on the numeric ID. Any unknown/new ID falls
 *  through to cancelled — conservative for an "active auctions" listing. */
const ACTIVE_ESITO_ID = 0

/** Build Auction objects by merging map data (lat/lng) with detail data. */
export function buildAuctions(
  mapEntries: MapEntry[],
  details: DetailEntry[],
  regionName: string,
  platform: string,
): Auction[] {
  const mapByLot = new Map<number, MapEntry>(mapEntries.map((e) => [e.idLotto, e]))

  return details.map((d): Auction => {
    const map = mapByLot.get(d.idLotto)
    const geo =
      map?.geolocalizzato && map.latitudine != null && map.longitudine != null
        ? { lat: map.latitudine, lng: map.longitudine }
        : null
    const auctionDateIso = pickTerminIso(d.dataVendita, d.dataFineGara, d.dataUdienza)
    const thumbnailUrl = d.urlPhoto ? `${AGI_BASE}${d.urlPhoto}` : null
    const detailUpstream = d.urlSchedaDettagliata ? `${AGI_BASE}${d.urlSchedaDettagliata}` : null
    const address = buildAddress(d.indirizzo, d.comune, d.provincia)

    return {
      platform,
      country: 'it',
      region: regionName,
      externalId: String(d.idLotto),
      caseNumber: d.ruolo ?? '',
      authority: d.tribunale ?? '',
      title: cleanTipologia(d.tipologia),
      address,
      marketValueEur: null,
      marketValueText: null,
      // The detail page replaces it with the lowest admissible offer.
      startingBid: d.prezzoBase ?? null,
      auctionDateIso,
      auctionDateText: formatTerminText(auctionDateIso),
      cancelled: d.esito != null && d.esito.ID !== ACTIVE_ESITO_ID,
      sourceUpdatedIso: map?.dataUltimoAggiornamento ?? null,
      pdfUrl: null,
      detailUrl: detailUpstream,
      pdfUrlUpstream: null,
      detailUrlUpstream: detailUpstream,
      attachments: [],
      description: d.descrizione ?? null,
      photoCount: d.hasFoto ? 1 : 0,
      thumbnailUrl,
      lat: geo?.lat ?? null,
      lng: geo?.lng ?? null,
    }
  })
}
