import { describe, expect, it, vi } from 'vitest'
import { findCatalogEntry, parseCatalogEntry, readCatalogPages } from './catalog'

// Trimmed `pdftotext -layout` output of a catalog page holding two objects.
const PAGE = `
                          Köln | 11. Dezember 2026 | ab 12.00 Uhr

                          Waldgrundstück in 92726 Waidhaus, unmittel-
                          bar an der A6 Richtung Nürnberg, Flst. 1373/3                        2
                             Bayern                         vertragsfrei

                          Grundstücksgröße: 1.852 m² (gemäß Grundbuch)
                          Objektbeschreibung: Das Waldgrundstück ist überwiegend durch dichten Ge-
                          hölz- und Baumbestand geprägt.

                          Mindestgebot: € 1.200,–*

     09337 Hohenstein-Ernstthal,
     Hüttengrund 65d                                                  25
         Sachsen                          bezugsfrei

     Lage: Ruhige Stadtrandlage am Waldrand.
     Grundstücksgröße: ca. 1.412 m²
     Wohnfläche: ca. 95 m² inkl. Terrasse (geschätzt)
     Objektbeschreibung: Wohnhaus als Bungalow, Bj. 1984, drei Zimmer.

     Mindestgebot: € 98.000,–*

26   *zzgl. Auktionsaufgeld auf den Zuschlagspreis
`

describe('findCatalogEntry', () => {
  it('picks the object by postcode and limit and reads its labelled areas', () => {
    const entry = findCatalogEntry(PAGE, {
      title: 'Wohnhaus im Bungalowstil',
      address: 'Hüttengrund 65d, 09337 Hohenstein-Ernstthal',
      startingBid: 98000,
    })
    const facts = parseCatalogEntry(entry!, 'Wohnhaus im Bungalowstil')
    expect(facts).toMatchObject({ landAreaSqm: 1412, livingAreaSqm: 95 })
    expect(facts!.description).toContain('Bj. 1984')
    expect(facts!.description).not.toContain('Waldgrundstück')
  })

  it('joins hyphenated lines', () => {
    const entry = findCatalogEntry(PAGE, { title: null, address: '92726 Waidhaus', startingBid: 1200 })
    expect(parseCatalogEntry(entry!, null)).toMatchObject({ landAreaSqm: 1852, livingAreaSqm: null })
    expect(parseCatalogEntry(entry!, null)!.description).toContain('Gehölz- und')
  })

  it('returns null for an object the page does not describe', () => {
    expect(findCatalogEntry(PAGE, { title: null, address: '01067 Dresden', startingBid: 98000 })).toBeNull()
  })

  it('does not report the whole parcel as the land of a flat', () => {
    const entry = findCatalogEntry(PAGE, { title: null, address: '09337 Hohenstein-Ernstthal', startingBid: 98000 })
    expect(parseCatalogEntry(entry!, 'Vermietete Eigentumswohnung')).toMatchObject({ landAreaSqm: null, livingAreaSqm: 95 })
  })
})

describe('readCatalogPages', () => {
  it('does not follow a catalog link to another host', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    await expect(readCatalogPages('http://169.254.169.254/user_upload/api/kataloge/x.pdf#page=1')).rejects.toThrow('foreign host')
    expect(fetchSpy).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
  })
})
