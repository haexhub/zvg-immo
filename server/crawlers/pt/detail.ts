import { fetch as undiciFetch } from 'undici'
import { hostLimiter } from '~/server/utils/host-limiter'
import type { Auction } from '~/types/auction'
import { PT_BASE, LIST_PATH, UA } from './constants'
import { eLeiloesAgent } from './agent'

// Node's global fetch is wrapped by the server plugin; undici's needs it here.
const fetch = hostLimiter.wrap(undiciFetch)

/** Subset of the per-evento payload from GET /api/Eventos/<referencia> —
 *  much richer than the list response (description, areas, gallery, coords). */
export interface PtEventoDetail {
  descricao: string | null
  observacoes: string | null
  /** Usable/living area in m² (0 for pure land lots). */
  areaUtilPrivativa: number | null
  /** Total area in m² — the plot for land lots and houses, the unit for flats. */
  areaTotal: number | null
  areaUtilDependente?: number | null
  /** e.g. 'Apartamento', 'Moradia', 'Rústico', 'Terreno Construção'. */
  subtipo?: string | null
  /** 'T3' = three bedrooms; 'não aplicável' for everything else. */
  tipologia?: string | null
  /** Encumbrances, e.g. a running lease that survives the sale. */
  onus?: { tipoDesc: string | null }[] | null
  fotos: { image: string | null }[] | null
  /** Decimal-degree coordinates, serialised as strings by the API. */
  coordenadasLAT: string | null
  coordenadasLON: string | null
  /** Real court case number/court, absent from the list response (which only
   *  has the e-leilões `referencia`). */
  processoNumero: string | null
  processoTribunal: string | null
}

export async function fetchEventoDetail(referencia: string): Promise<PtEventoDetail> {
  const res = await fetch(`${PT_BASE}${LIST_PATH}${encodeURIComponent(referencia)}`, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(20_000),
    dispatcher: eLeiloesAgent,
  })
  if (!res.ok) throw new Error(`e-leiloes.pt Eventos detail fetch failed for ${referencia}: ${res.status}`)
  const data = (await res.json()) as { item?: PtEventoDetail }
  if (!data.item) throw new Error(`e-leiloes.pt Eventos detail for ${referencia}: no item in response`)
  return data.item
}

/** Multiline text: keep the paragraph structure, just trim. */
function text(s: string | null | undefined): string | null {
  const t = s?.trim()
  return t || null
}

function positive(n: number | null | undefined): number | null {
  return n != null && Number.isFinite(n) && n > 0 ? n : null
}

// A tenth of a building doesn't come with its plot.
const SHARE_RE = /(^|[\s*(])\d{1,3}\/\d{1,4}(?![\d/])|\bquota\b|\bindivis|\bmetade\b/i

function applyAreas(auction: Auction, item: PtEventoDetail): void {
  const subtype = item.subtipo ?? ''
  const useful = positive(item.areaUtilPrivativa)
  const total = positive(item.areaTotal)
  const share = SHARE_RE.test(`${auction.title ?? ''} ${(item.descricao ?? '').slice(0, 200)}`)

  if (/r[uú]stico|terreno/i.test(subtype) || (!subtype && useful == null)) {
    const land = total ?? positive(item.areaUtilDependente) ?? useful
    if (land != null && !share) auction.sourceLandAreaSqm = land
    return
  }
  // Executors sometimes drop the decimal separator ("1380000" for a house).
  const typo = /moradia|apartamento/i.test(subtype) && (useful ?? 0) > 5000
  if (useful != null && !typo && !/garagem|arrumos/i.test(subtype)) {
    auction.sourceLivingAreaSqm = useful
  }
  // A total that merely adds up the unit's own areas says nothing about a plot.
  const unit = (useful ?? 0) + (positive(item.areaUtilDependente) ?? 0)
  const hasPlot = /moradia|pr[eé]dio|quinta|armaz[eé]m/i.test(subtype)
  if (hasPlot && !share && total != null && total > (useful ?? 0) && total !== unit) {
    auction.sourceLandAreaSqm = total
  }
}

export function applyDetail(auction: Auction, item: PtEventoDetail): void {
  const onus = (item.onus ?? []).map((o) => o.tipoDesc).filter(Boolean)
  const description = [
    text(item.descricao),
    text(item.observacoes),
    onus.length > 0 ? `Ónus: ${onus.join(', ')}` : null,
  ]
    .filter(Boolean)
    .join('\n\n')
  if (description) auction.description = description

  // The list crawl leaves caseNumber/authority empty; fill in the real court
  // case number/court once known.
  const processoNumero = text(item.processoNumero)
  if (processoNumero) auction.caseNumber = processoNumero
  const processoTribunal = text(item.processoTribunal)
  if (processoTribunal) auction.authority = processoTribunal

  applyAreas(auction, item)
  const bedrooms = positive(Number(item.tipologia?.match(/^T(\d+)/)?.[1]))
  if (bedrooms != null) auction.sourceRooms = bedrooms

  const photoUrls = (item.fotos ?? [])
    .map((f) => f.image)
    .filter((p): p is string => Boolean(p))
    .map((p) => `${PT_BASE}/${p}`)
  if (photoUrls.length > 0) {
    auction.photoUrls = photoUrls
    auction.photoCount = photoUrls.length
  }

  const lat = Number(item.coordenadasLAT)
  const lng = Number(item.coordenadasLON)
  if (Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0 && lng !== 0) {
    auction.lat = lat
    auction.lng = lng
  }
}
