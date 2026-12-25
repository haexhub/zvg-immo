import { describe, expect, it } from 'vitest'
import { parseAreas } from './areas'
import { parseDocuments, parseVer1, parseVer3 } from './detail'
import { parseListingHtml } from './list'

const listing = `<ul><li class="resultado-busqueda">
  <h3>SUBASTA SUB-JA-2026-269100</h3>
  <h4>Sección Familia TI Móstoles. Plz.n 1 - MOSTOLES </h4>
  <p>Expediente: 0885/14</p>
  <p>Estado: Celebrándose - [Conclusión prevista: 13/01/2027 a las 18:00:00]</p>
  <p>CUOTA INDIVISA 50% NUDA PROPIEDAD URBANA CALLE TRAVESIA DE LA NORIA 6 28921 ALCORCON MADRID </p>
</li></ul>`

const ver1 = `<table>
  <tr><th>Fecha de conclusi&#xF3;n</th><td>07-01-2027 18:00:00 CET (ISO: 2027-01-07T18:00:00+01:00)</td></tr>
  <tr><th>Lotes</th><td>4</td></tr>
  <tr><th>Valor subasta</th><td>Ver valor de subasta en cada lote</td></tr>
  <tr><th>Tasaci&#xF3;n</th><td>0,00 &#x20AC;</td></tr>
  <tr><th>Importe del dep&#xF3;sito</th><td>48.126,49 &#x20AC;</td></tr>
</table>
<ul class="enlaces"><li class="puntoPDF">
  <a href="verDocumento.php?idSub=SUB-JA-2026-260968&amp;idDoc=2-d42ae6" target="_blank">DECRETO CONVOCANDO SUBASTA.</a>
</li></ul>`

const ver3 = `<h4>Bien 1 - Inmueble (Solar)</h4><table>
  <tr><th>Descripci&#xF3;n</th><td>URBANA. PARCELA DE TERRENO.</td></tr>
  <tr><th>Situaci&#xF3;n posesoria</th><td>No consta</td></tr>
  <tr><th>Cargas</th><td>86.198,58 &#x20AC;</td></tr>
</table>`

describe('boe listing paragraphs', () => {
  it('reads title and date past the Expediente line', () => {
    const [auction] = parseListingHtml(listing, '28', 'boe').auctions
    expect(auction?.title).toMatch(/^CUOTA INDIVISA/)
    expect(auction?.auctionDateIso).toBe('2027-01-13T18:00:00')
    expect(auction?.address).toContain('28921 ALCORCON')
  })
})

describe('boe detail tabs', () => {
  it('drops placeholder amounts and keeps date, lots and deposit', () => {
    expect(parseVer1(ver1)).toMatchObject({
      tasacionEur: null,
      tasacionText: null,
      valorSubastaText: null,
      conclusionText: '07/01/2027 a las 18:00:00',
      depositEur: 48126.49,
      lotCount: 4,
    })
  })

  it('collects the linked documents', () => {
    expect(parseDocuments(ver1)).toEqual([
      expect.objectContaining({
        kind: 'announcement',
        label: 'DECRETO CONVOCANDO SUBASTA.',
        fileId: '2-d42ae6',
        proxyUrl:
          'https://subastas.boe.es/verDocumento.php?idSub=SUB-JA-2026-260968&idDoc=2-d42ae6',
      }),
    ])
  })

  it('reads asset type and encumbrances', () => {
    expect(parseVer3(ver3)).toMatchObject({
      assetType: 'Solar',
      charges: '86.198,58 €',
      possession: null,
    })
  })
})

describe('parseAreas', () => {
  it.each([
    ['con una superficie útil de 84,30 metros cuadrados; plaza de garaje nº 92', 84.3],
    ['TIENE UNA SUPERFICIE TOTAL CONSTRUIDA DE 383,51 M2. JARDÍN DE 219,93 M2.', 383.51],
    ['una superficie útil aproximada de ciento tres metros (103,52 m²)', 103.52],
    ['superficie construida de 96,44 metros cuadrados', 96.44],
    ['Ocupa una superficie de 110,70 metros cuadrados.', 110.7],
    ['CUATRO DORMITORIOS. MIDE: 78,84 M2. LINDA: FRENTE', 78.84],
  ])('reads the dwelling size from %s', (text, expected) => {
    expect(parseAreas(text, 'Vivienda')).toEqual({ sourceLivingAreaSqm: expected })
  })

  it('stays empty when several dwelling sizes are stated', () => {
    const text = 'superficie útil de 40 m2 en planta baja y superficie útil de 35 m2 en planta alta'
    expect(parseAreas(text, 'Vivienda')).toEqual({})
  })

  it('does not take the plot of a house for its living area', () => {
    expect(parseAreas('Vivienda unifamiliar. Ocupa una superficie de 300 m2', 'Vivienda')).toEqual({})
  })

  it('reads land only for whole parcels', () => {
    const text = 'PARCELA con una superficie de 1.250,50 metros cuadrados'
    expect(parseAreas(text, 'Solar')).toEqual({ sourceLandAreaSqm: 1250.5 })
    expect(parseAreas(`50% en proindivisión indivisa. ${text}`, 'Solar')).toEqual({})
    expect(parseAreas(text, 'Garaje')).toEqual({})
  })
})
