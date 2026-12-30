import { describe, expect, it } from 'vitest'
import { parseDetail } from './detail'

/** Renders the Bootstrap-style label rows the Lotus-Domino detail pages use
 *  (structure verified live against BG Steyr / BG Urfahr Edikte, 2026-07-17). */
function detailHtml(rows: Array<[string, string]>): string {
  const body = rows
    .map(
      ([label, value]) =>
        `<div class="row"><span class="col-sm-3 text-muted">${label}:</span><p class="col-sm-9">${value}</p></div>`,
    )
    .join('\n')
  return `<html><body><div id="title2">BG Steyr, 12 E 117/26m</div>${body}</body></html>`
}

const BASE_ROWS: Array<[string, string]> = [
  ['Dienststelle', 'BG Steyr (492)'],
  ['Aktenzeichen', '12 E 117/26m'],
  ['Versteigerungstermin', 'am 17.8.2026 um 10:30 Uhr'],
  ['Versteigerungsort', 'Bezirksgericht Steyr, Saal A Erdgeschoss'],
  ['Grundbuch', '45101 Asten'],
  ['EZ', '159'],
  ['Liegenschaftsadresse', 'Edelweißstraße 9'],
  ['PLZ/Ort', '4481 Asten'],
  ['Kategorie(n)', 'Einfamilienhaus'],
  ['Beschreibung (WE)', 'Teilunterkellertes Wohnhaus mit Erdgeschoss und Obergeschoss.'],
  ['Grundstücksgröße', '1.438 m²'],
  ['Objektgröße', '536,02 m²'],
  ['Schätzwert', '350.000,00 EUR'],
  ['Vadium', '35.000,00 EUR'],
  ['Geringstes Gebot', '175.000,00 EUR'],
]

describe('parseDetail', () => {
  it('maps Objektgröße to living area for Wohnung/Haus categories', () => {
    const info = parseDetail(detailHtml(BASE_ROWS))
    expect(info.sourceLivingAreaSqm).toBe(536.02)
    expect(info.sourceLandAreaSqm).toBe(1438)
    expect(info.schaetzwertEur).toBe(350000)
    expect(info.caseNumber).toBe('12 E 117/26m')
    expect(info.address).toBe('Edelweißstraße 9, 4481 Asten')
  })

  it('maps Objektgröße to land area for Grundstück categories', () => {
    const rows = BASE_ROWS.filter(([l]) => !['Kategorie(n)', 'Grundstücksgröße', 'Objektgröße'].includes(l))
    rows.push(['Kategorie(n)', 'Grundstück'], ['Objektgröße', '800 m²'])
    const info = parseDetail(detailHtml(rows))
    expect(info.sourceLivingAreaSqm).toBeNull()
    expect(info.sourceLandAreaSqm).toBe(800)
  })

  it('keeps Objektgröße out of the structured fields when the category is unclear', () => {
    const rows = BASE_ROWS.filter(([l]) => !['Kategorie(n)', 'Grundstücksgröße'].includes(l))
    const info = parseDetail(detailHtml(rows))
    expect(info.sourceLivingAreaSqm).toBeNull()
    expect(info.sourceLandAreaSqm).toBeNull()
    expect(info.description).toContain('Objektgröße: 536,02 m²')
  })

  it('adds the labeled info block to the description', () => {
    const info = parseDetail(detailHtml(BASE_ROWS))
    const b = info.description ?? ''
    expect(b).toContain('Teilunterkellertes Wohnhaus')
    expect(b).toContain('Kategorie: Einfamilienhaus')
    expect(b).toContain('Objektgröße: 536,02 m²')
    expect(b).toContain('Grundstücksgröße: 1.438 m²')
    expect(b).toContain('Versteigerungsort: Bezirksgericht Steyr, Saal A Erdgeschoss')
    expect(b).toContain('Vadium: 35.000,00 EUR')
    expect(b).toContain('Geringstes Gebot: 175.000,00 EUR')
    expect(b).toContain('Grundbuch: 45101 Asten, EZ 159')
  })

  it('omits Grundbuch from the description when the row is not the short form', () => {
    const rows = BASE_ROWS.filter(([l]) => l !== 'Grundbuch')
    rows.push(['Grundbuch', 'x'.repeat(80)])
    expect(parseDetail(detailHtml(rows)).description).not.toContain('Grundbuch:')
  })

  it('still exposes vadium/geringstes Gebot/versteigerungsOrt as fields', () => {
    const info = parseDetail(detailHtml(BASE_ROWS))
    expect(info.vadiumText).toBe('35.000,00 EUR')
    expect(info.geringstesGebotText).toBe('175.000,00 EUR')
    expect(info.versteigerungsOrt).toBe('Bezirksgericht Steyr, Saal A Erdgeschoss')
  })

  it('does not report the shared plot as the land of a flat', () => {
    const rows = BASE_ROWS.filter(([l]) => l !== 'Kategorie(n)')
    rows.push(['Kategorie(n)', 'Eigentumswohnung'])
    const info = parseDetail(detailHtml(rows))
    expect(info.sourceLandAreaSqm).toBeNull()
    expect(info.sourceLivingAreaSqm).toBe(536.02)
    expect(info.description).toContain('Gesamtliegenschaft: 1.438 m²')
  })

  it('reports no areas for a fraction of a property', () => {
    const info = parseDetail(detailHtml(BASE_ROWS), 'Mietzinshaus - 1/6-Anteil')
    expect(info.sourceLandAreaSqm).toBeNull()
    expect(info.sourceLivingAreaSqm).toBeNull()
  })

  it('reports no living area for an office held as a unit', () => {
    const rows = BASE_ROWS.filter(([l]) => l !== 'Kategorie(n)')
    rows.push(['Kategorie(n)', 'Wohnungseigentumsobjekt'])
    expect(parseDetail(detailHtml(rows), 'Büro B1 Stiege IIf').sourceLivingAreaSqm).toBeNull()
  })

  it('reads the asking price of a voluntary auction without a Schätzwert', () => {
    const rows = BASE_ROWS.filter(([l]) => l !== 'Schätzwert')
    rows.push(['Ausrufpreis', '4.000.000,00 EUR'])
    const info = parseDetail(detailHtml(rows))
    expect(info.ausrufpreisEur).toBe(4000000)
    expect(info.schaetzwertEur).toBeNull()
  })
})
