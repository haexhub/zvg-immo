import { load } from 'cheerio'
import type { Auction } from '~/types/auction'
import { mapRow, type HrListed } from './list'

/** A Licitator lot as the register lists it. */
export interface HrLicitatorListed extends HrListed {
  poslBrSpisa: string
  nazIzd: string
  pocCijenaNdmt: number
  /** "23.02.2027. 11:59:59" */
  zavNdmtFmt: string
}

/** "55.000,00 EUR" → "55000.00" */
function decimal(raw: string): string {
  return raw.replace(/[^\d,]/g, '').replace(',', '.')
}

/** `null` for a sale of goods or rights, which has no property table. */
export function buildLicitatorAuction(listed: HrLicitatorListed, html: string): Auction | null {
  const $ = load(html)
  if ($('#nekretnineDetaljiTablica').length === 0) {
    if ($('table[id$="DetaljiTablica"]').length > 0) return null
    throw new Error(`ponip.fina.hr detail: not a lot page (${listed.uuid})`)
  }
  // A value may be empty; a missing label means the markup changed.
  const field = (label: string) => {
    const heading = $('strong').filter((_, el) => $(el).text().trim() === label).first()
    if (heading.length === 0) throw new Error(`ponip.fina.hr detail: no field "${label}" (${listed.uuid})`)
    return heading.closest('.row').children('div').eq(1).text().replace(/\s+/g, ' ').trim()
  }
  return mapRow({
    'Nadležno tijelo': listed.nazIzd,
    'Poslovni broj spisa': listed.poslBrSpisa,
    Opis: field('Opis'),
    'Vrsta predmeta prodaje': 'nekretnina',
    'Utvrđena vrijednost': decimal(field('Utvrđena vrijednost')),
    'ID nadmetanja': String(listed.idNdmt),
    'Datum i vrijeme završetka nadmetanja': listed.zavNdmtFmt.replace(/^(\d{2})\.(\d{2})\.(\d{4})\./, '$3-$2-$1'),
    'Početna cijena za nadmetanje': String(listed.pocCijenaNdmt),
    'Iznos jamčevine': decimal(field('Iznos jamčevine')),
  }, listed.uuid)
}
