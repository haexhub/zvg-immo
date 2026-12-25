import { describe, expect, it } from 'vitest'
import { parseGrundbuchLandAreaSqm } from './land-area'

function page(grundbuch: string, description = '', objekt = 'Einfamilienhaus: Hauptstraße 1'): string {
  return (
    `<table><tr><td>Grundbuch:</td><td>${grundbuch}</td></tr>` +
    `<tr><td>Objekt/Lage:</td><td>${objekt}</td></tr>` +
    `<tr><td>Beschreibung:</td><td>${description}</td></tr></table>`
  )
}

const tr = (...cells: string[]) => `<tr>${cells.map((c) => `<td><p>${c}</p></td>`).join('')}</tr>`

describe('parseGrundbuchLandAreaSqm variants', () => {
  it('reads the labelled "m²:" field (sachsen 41351 form)', () => {
    const html = page(
      '<p>Objektart: Grundstück<br> Grundbuchamt: Zwickau<br> Gemarkung: Planitz<br> Blatt: 3329<br> Flurstück: 1322<br> m²: 422</p>',
    )
    expect(parseGrundbuchLandAreaSqm(html)).toBe(422)
  })

  it('sums distinct labelled parcels once', () => {
    const entry = (flurstueck: string, size: string) =>
      `Gemarkung: Langenau<br> Flurstück: ${flurstueck}<br> m²: ${size}<br>Lage: Hauptstraße 172<br><br>`
    const html = page(`<p>${entry('341/a', '1.530')}${entry('394/a', '360')}${entry('394/a', '360')}</p>`)
    expect(parseGrundbuchLandAreaSqm(html)).toBe(1890)
  })

  it('reads an area that is not the last part of the entry', () => {
    const html = page('<p>Bad Liebenwerda; Flur 4, Flurstück 2319; Gebäude- und Freifläche; 810 m²; Blatt 710</p>')
    expect(parseGrundbuchLandAreaSqm(html)).toBe(810)
  })

  it('reads "qm" entries with one area per parcel', () => {
    const html = page('<p>Blatt 4109 BV 1<br>Flst. 1066/2, Gebäude- und Freifläche, 1744 qm<br>Flst. 1066/20, Grünfläche 1541 qm</p>')
    expect(parseGrundbuchLandAreaSqm(html)).toBe(3285)
  })

  it('sums the m² column of a pasted parcel table', () => {
    const table =
      '<table>' +
      tr('Gemarkung', 'Flur, Flurstück', 'm²', 'Blatt') +
      tr('Zerf', 'Flur 31 Nr. 208', '262', '2086') +
      tr('Zerf', 'Flur 31 Nr. 226', '1.096', '2086') +
      '</table>'
    expect(parseGrundbuchLandAreaSqm(page(`<p>Grundbuch von Zerf</p>${table}`))).toBe(1358)
  })

  it('converts a Hektar column found in the description', () => {
    const table = '<table>' + tr('Gemarkung', 'Flurstück', 'Hektar') + tr('Einberg', '30', '0,1398') + '</table>'
    expect(parseGrundbuchLandAreaSqm(page('<p>Blatt 2776</p>', table))).toBe(1398)
  })

  it('reads register lines of the description but not prose', () => {
    const entry = '<p>lfd. Nr. 2, Gemarkung Köthen, Flur 32, Flurstück 44, Dorfstraße 9 a, Größe: 832 m²</p>'
    expect(parseGrundbuchLandAreaSqm(page('<p>Blatt 1</p>', entry))).toBe(832)
    const prose = '<p>Das Flurstück 395 ist ein Stellplatz. Die Grundstücksfläche beträgt 11 m2.</p>'
    expect(parseGrundbuchLandAreaSqm(page('<p>Blatt 1</p>', prose))).toBeNull()
  })

  it('ignores a condominium, whose parcel is not the unit’s land', () => {
    const html = page('<p>Objektart: Wohnungseigentum<br> Flurstück: 1517<br> m²: 1.070</p>')
    expect(parseGrundbuchLandAreaSqm(html)).toBeNull()
  })
})
