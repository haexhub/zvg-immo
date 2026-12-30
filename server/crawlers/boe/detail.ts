import type { Attachment, Auction } from '~/types/auction'
import { archiveDetailCapture } from '~/server/utils/fetch-archive'
import type { DocumentIdentity } from '~/server/utils/raw-archive'
import { BOE_BASE } from './constants'
import { boeFetch, looksLikeCaptcha, markBoeCaptcha } from './fetch'
import { clean, decodeEntities, parseEuroEs } from './text'

/**
 * Subset of fields we extract from /detalleSubasta.php.
 * Fields stay nullable because not every auction populates every row.
 */
export interface DetailInfo {
  /** From ver=1 "Tasación" — the appraised market value, mapped to marketValueEur. */
  tasacionEur: number | null
  tasacionText: string | null
  /** From ver=1 "Valor subasta" — minimum acceptable bid amount. */
  valorSubastaText: string | null
  /** From ver=1 "Anuncio BOE" — BOE-B-yyyy-... id. */
  anuncioBoeId: string | null
  /** From ver=1 "Fecha de conclusión", local wall-clock time. */
  conclusionText: string | null
  /** From ver=1 "Importe del depósito". */
  depositEur: number | null
  /** From ver=1 "Lotes"; 1 when the auction has no separate lots. */
  lotCount: number
  /** Documents linked on the detail tabs (public PDF downloads). */
  attachments: Attachment[]
  /** From ver=3, only when the source states them. */
  possession: string | null
  charges: string | null
  /** From ver=3 "Bien N - Inmueble (Vivienda)". */
  assetType: string | null
  /** Long descripción from ver=3. Falls back to null. */
  description: string | null
  /** From ver=3 "Referencia catastral" — the cadastral parcel reference. */
  referenciaCatastral: string | null
  /** Best-effort formatted street address from ver=3 columns. */
  address: string | null
}

async function fetchTab(idSub: string, ver: 1 | 3): Promise<string> {
  const url = `${BOE_BASE}/detalleSubasta.php?idSub=${encodeURIComponent(idSub)}&ver=${ver}`
  const html = await boeFetch(url)
  if (looksLikeCaptcha(html)) {
    console.warn(
      `[boe] CAPTCHA on detail ${idSub} ver=${ver} at ${new Date().toISOString()} — arming 24h cooldown`,
    )
    await markBoeCaptcha()
    throw new Error(`BOE CAPTCHA on ${idSub} ver=${ver}`)
  }
  return html
}

/** Pulls `<th>Label</th><td>Value</td>` rows out of a BOE detail table.
 *  The labels are the only stable handle since attribute classes change
 *  between AT/JA/NE subastas. */
function extractTablePairs(html: string): Map<string, string> {
  const pairs = new Map<string, string>()
  const re = /<th[^>]*>([\s\S]*?)<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>/g
  for (const m of html.matchAll(re)) {
    const k = clean((m[1] ?? '').replace(/<[^>]+>/g, ''))
    const v = clean((m[2] ?? '').replace(/<[^>]+>/g, ' '))
    if (k) pairs.set(k.toLowerCase(), v)
  }
  return pairs
}

const positive = (n: number | null): number | null => (n != null && n > 0 ? n : null)

/** Skips "no consta" placeholders. */
const stated = (s: string | null | undefined): string | null =>
  s && !/no consta/i.test(s) ? s : null

export function parseDocuments(html: string): Attachment[] {
  const out = new Map<string, Attachment>()
  const re = /<a[^>]+href="(verDocumento\.php\?[^"]+)"[^>]*>([\s\S]*?)<\/a>/g
  for (const m of html.matchAll(re)) {
    const url = `${BOE_BASE}/${decodeEntities(m[1] ?? '')}`
    const fileId = url.match(/idDoc=([\w-]+)/)?.[1]
    if (!fileId) continue
    const label = clean((m[2] ?? '').replace(/<[^>]+>/g, '')) || 'Documento'
    const kind = /tasaci|aval[uú]o/i.test(label)
      ? 'appraisal'
      : /edicto|decreto|anuncio/i.test(label)
        ? 'announcement'
        : 'other'
    out.set(fileId, {
      kind,
      label,
      filename: `${fileId}.pdf`,
      sizeBytes: null,
      fileId,
      proxyUrl: url,
    })
  }
  return [...out.values()]
}

export function parseVer1(html: string) {
  const p = extractTablePairs(html)
  const tasacion = p.get('tasación') ?? p.get('tasacion') ?? ''
  // "0,00 €" and "see each lot" are not an appraisal.
  const tasacionEur = positive(parseEuroEs(tasacion))
  const valorSubasta = p.get('valor subasta') ?? ''
  const end = (p.get('fecha de conclusión') ?? '').match(
    /(\d{2})-(\d{2})-(\d{4})(?: (\d{2}:\d{2}:\d{2}))?/,
  )
  return {
    tasacionEur,
    tasacionText: tasacionEur != null ? tasacion : null,
    valorSubastaText: positive(parseEuroEs(valorSubasta)) != null ? valorSubasta : null,
    anuncioBoeId: p.get('anuncio boe') ?? null,
    conclusionText: end ? `${end[1]}/${end[2]}/${end[3]}${end[4] ? ` a las ${end[4]}` : ''}` : null,
    depositEur: positive(parseEuroEs(p.get('importe del depósito') ?? '')),
    lotCount: Number(p.get('lotes')) || 1,
  }
}

export function parseVer3(html: string) {
  const p = extractTablePairs(html)
  const description = p.get('descripción') ?? p.get('descripcion') ?? null
  // Filter per field BEFORE composing — otherwise a valid CP would be dropped
  // together with a "no consta" localidad.
  const referenciaCatastral = stated(p.get('referencia catastral'))
  const street = stated(p.get('dirección') ?? p.get('direccion'))
  const cp = stated(p.get('código postal') ?? p.get('codigo postal'))
  const localidad = stated(p.get('localidad'))
  const provincia = stated(p.get('provincia'))
  const cpLocalidad = [cp, localidad].filter(Boolean).join(' ').trim() || null
  const parts = [street, cpLocalidad, provincia, 'España'].filter(
    (s): s is string => Boolean(s),
  )
  const address = parts.length >= 2 ? parts.join(', ') : null
  const assetType = html.match(/<h4>\s*Bien\s+\d+\s*-\s*Inmueble\s*\(([^)<]+)\)/)?.[1]
  return {
    description,
    referenciaCatastral,
    address,
    possession: stated(p.get('situación posesoria')),
    charges: stated(p.get('cargas')),
    assetType: assetType ? clean(assetType) : null,
  }
}

/** Fetches both relevant detail tabs for one subasta and merges them. */
export async function fetchDetail(auction: Auction): Promise<DetailInfo> {
  const identity: DocumentIdentity = {
    platform: auction.platform,
    country: auction.country,
    region: auction.region,
    externalId: auction.externalId,
    caseNumber: auction.caseNumber,
    authority: auction.authority,
  }
  const capturedAt = new Date().toISOString()
  // Promise.all is safe here — the shared rate gate in fetch.ts serializes
  // both requests internally, so MIN_GAP_MS still applies between them.
  const [v1, v3] = await Promise.all([
    fetchTab(auction.externalId, 1),
    fetchTab(auction.externalId, 3),
  ])
  // This HTML is the only record of tasación/descripción/dirección/referencia
  // catastral, so it's the G1 archive target here.
  // Both tabs are archived as one capture: recordCapture dedups on
  // (kind, platform, externalId), so archiving them separately would make
  // the two distinct docs ping-pong and mint a capture row every run.
  const url = `${BOE_BASE}/detalleSubasta.php?idSub=${encodeURIComponent(auction.externalId)}`
  const combined = Buffer.from(`${v1}\n<!-- boe:ver=3 -->\n${v3}`, 'utf8')
  await archiveDetailCapture(combined, identity, url, capturedAt)
  const attachments = parseDocuments(`${v1}\n${v3}`)
  return { ...parseVer1(v1), ...parseVer3(v3), attachments }
}

/**
 * Sequentially enriches the auctions in place. Per-auction errors are
 * swallowed — partial enrichment is better than none if BOE rate-limits a
 * handful of requests mid-batch.
 */
export async function enrichInBatches(
  auctions: Auction[],
  apply: (auction: Auction, info: DetailInfo) => void,
): Promise<{ enriched: number; errors: number; firstError?: unknown }> {
  let enriched = 0
  let errors = 0
  let firstError: unknown
  for (const auction of auctions) {
    try {
      const info = await fetchDetail(auction)
      apply(auction, info)
      enriched++
    } catch (err) {
      // Swallowed on purpose — partial enrichment is better than aborting
      // the whole batch — but emit at debug level so the rare BOE captcha
      // / 5xx is visible when investigating.
      console.debug(`[boe] detail enrichment failed for ${auction.externalId}: ${(err as Error).message}`)
      errors++
      firstError ??= err
    }
  }
  return { enriched, errors, firstError }
}
