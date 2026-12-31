import { load } from 'cheerio'
import type { FetchedResult } from '~/types/auction-result'
import { SourceRateLimitedError } from '~/server/utils/source-rate-limit'
import type { ResultRef } from '../types'
import { BOE_BASE } from './constants'
import { boeFetch, looksLikeCaptcha, markBoeCaptcha } from './fetch'
import { clean, parseEuroEs } from './text'

const final = { state: 'final', currency: 'EUR', rental: false } as const
const NO_BID = /^(Sin puja|La subasta no ha recibido pujas\.)$/

/** One cell of the lot table, or what stands under "Puja máxima". The highest
 *  bid is not an award: the court or authority decides on it afterwards, and
 *  the portal does not publish that. */
function bidResult(text: string): FetchedResult {
  if (NO_BID.test(text)) return { ...final, outcome: 'no_bid', price: null }
  const price = /^[\d.]+,\d{2} ?€$/.test(text) ? parseEuroEs(text) : null
  if (!price) throw new Error(`BOE result: unknown bid wording "${text.slice(0, 60)}"`)
  return { ...final, outcome: 'highest_bid', price }
}

/** The bids tab (ver=5) of one subasta. */
export function parseBoeResult(html: string, externalId: string): FetchedResult {
  const $ = load(html)
  const content = $('#contenido')
  if (clean(content.find('h2').first().text()) !== `Subasta ${externalId}`) {
    throw new Error(`BOE result: not the page of ${externalId}`)
  }
  const notices = clean(content.find('div.aviso').text())
  if (/subasta (ha sido |se encuentra )?cancelada/i.test(notices)) return { ...final, outcome: 'cancelled', price: null }
  // Bids shown while suspended or running are not the end ones.
  if (/temporalmente suspendida/i.test(notices)) return { state: 'pending' }
  const block = $('#idBloqueDatos8')
  if (/actual/i.test(block.find('h4').first().text())) return { state: 'pending' }
  if (!/ha concluido su periodo de pujas/i.test(notices)) throw new Error(`BOE result: unknown state of ${externalId}`)

  const table = block.find('table')
  if (!table.length) return bidResult(clean(block.find('strong.destaca, p.centrador').text()))
  // The stored auction is the whole subasta: one lot's figure is not its price,
  // so several lots have a result only when nobody bid on any.
  const lots = table.find('td[headers="cantidad"]').toArray().map((cell) => bidResult(clean($(cell).text())))
  if (!lots.length) throw new Error(`BOE result: no lots of ${externalId}`)
  return lots.every((lot) => lot.state === 'final' && lot.outcome === 'no_bid') ? lots[0]! : { state: 'pending' }
}

export async function fetchResult({ externalId }: ResultRef): Promise<FetchedResult> {
  const html = await boeFetch(`${BOE_BASE}/detalleSubasta.php?idSub=${encodeURIComponent(externalId)}&ver=5`)
  if (looksLikeCaptcha(html)) {
    console.warn(`[boe] CAPTCHA on result ${externalId} at ${new Date().toISOString()} — arming 24h cooldown`)
    await markBoeCaptcha()
    // Ends the platform's result run instead of counting against this auction.
    throw new SourceRateLimitedError(`BOE CAPTCHA on result ${externalId}`)
  }
  return parseBoeResult(html, externalId)
}
