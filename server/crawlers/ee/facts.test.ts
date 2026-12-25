import { describe, expect, it } from 'vitest'
import { parseEeFacts } from './facts'

describe('parseEeFacts', () => {
  it('reads living area and rooms of a flat but not the association plot', () => {
    const facts = parseEeFacts(
      '3 toaline korter Soo 14, Paide',
      'kantud korteriomand (3 toaline korter üldpinnaga 66,1 m2). Kinnisasja pindala 5569,0 m2.',
    )
    expect(facts).toEqual({ sourceLivingAreaSqm: 66.1, sourceLandAreaSqm: null, sourceRooms: 3 })
  })

  it('reads plot, dwelling area and rooms of a house', () => {
    const facts = parseEeFacts(
      'Maasika, Puhmu küla',
      'elamumaa 100% pindalaga 4915,0 m2. Kinnistul asub elamu suletud netopinnaga 93,7 m². 4-toaline puitmaja.',
    )
    expect(facts).toEqual({ sourceLivingAreaSqm: 93.7, sourceLandAreaSqm: 4915, sourceRooms: 4 })
  })

  it('reads land in hectares and prefers a stated total over single parcels', () => {
    expect(parseEeFacts('Kinnistu', 'maatulundusmaa pindala 21,06 ha').sourceLandAreaSqm).toBe(210600)
    const total = parseEeFacts('Äripind', 'kogupindala on 28145 m², üks katastriüksus pindalaga 74 m2')
    expect(total.sourceLandAreaSqm).toBe(28145)
  })

  it('takes nothing from building footprints, contradicting parcels or shares', () => {
    expect(parseEeFacts('Kinnistu', 'garaaž, ehitusalune pindala 325 m2').sourceLandAreaSqm).toBeNull()
    expect(parseEeFacts('Kinnistud', 'pindala 11645 m2. Hoidla, pindala 7727 m2.').sourceLandAreaSqm).toBeNull()
    expect(parseEeFacts('1/2 kaasomandi osa kinnistust', 'pindala 1737,0 m2')).toEqual({
      sourceLivingAreaSqm: null,
      sourceLandAreaSqm: null,
      sourceRooms: null,
    })
  })
})
