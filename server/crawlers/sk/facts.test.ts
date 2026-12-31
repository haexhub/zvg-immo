import { describe, expect, it } from 'vitest'
import { parseSkAnnouncement, parseSkResult } from './facts'

describe('parseSkAnnouncement', () => {
  it.each([
    ['katastrálne územie: Staré Mesto, obec: Bratislava — Staré Mesto, okres:\nBratislava I, Okresný úrad', 'Bratislava — Staré Mesto', 'Bratislava I'],
    ['parc. KN č.1429/7 k.ú Hnúšťa, obec Hnúšťa, okres Rimavská Sobota — pôvodná časť', 'Hnúšťa', 'Rimavská Sobota'],
    ['v katastrálnom území Vranov nad Topľou, obec Vranov nad Topľou, okres Vranov nad\nTopľou, zapísané na LV', 'Vranov nad Topľou', 'Vranov nad Topľou'],
    ['LV č. 1561, okres: Gelnica, obec: Smolník,\nkatastrálne územie: Smolník.', 'Smolník', 'Gelnica'],
    ['nachádzajúce sa v okrese: Malacky, obec: Záhorská Ves, katastrálne', 'Záhorská Ves', 'Malacky'],
    ['Okres: Michalovce, Obec: VEĽKÉ KAPUŠANY, Katastrálne', 'Veľké Kapušany', 'Michalovce'],
  ])('reads municipality and district from "%s"', (text, municipality, district) => {
    expect(parseSkAnnouncement(text)).toMatchObject({ municipality, district })
  })

  it('does not run a district into the next line', () => {
    expect(parseSkAnnouncement('obec Smolník, okres Gelnica\nNajnižšie podanie:')).toMatchObject({ district: 'Gelnica' })
    expect(parseSkAnnouncement('obec Nový Život, okres Dunajská\nStreda\nKatastrálne')).toMatchObject({ district: 'Dunajská Streda' })
  })

  it('names no place when the document states none', () => {
    expect(parseSkAnnouncement('nachádza sa v extraviláne obce. Okresný úrad Obec Katastrálne územie'))
      .toMatchObject({ municipality: null, district: null })
  })

  it.each([
    ['Najnižšie podanie: 40.650,00 € Minimálne prihodenie: 500,00 €', 40650],
    ['Najnižšie podanie: — 382.000 EUR', 382000],
    ['Najnižšie podanie: 350 600,00 EUR', 350600],
    ['K. Najnižšie podanie 825 000,00 € (slovom', 825000],
    ['E/ Najnižšie podanie: 123.750,- EUR', 123750],
    ["Najnižšie podanie: ' 382.000 EUR", 382000],
    ['NajniZSie podanie: 415.000 EUR', 415000],
  ])('reads the lowest bid from "%s"', (text, startingBid) => {
    expect(parseSkAnnouncement(text).startingBid).toBe(startingBid)
  })

  it('takes no lowest bid from a sentence about it', () => {
    expect(parseSkAnnouncement('ak najnižšie podanie hnuteľných vecí presiahne 16 596 eur').startingBid).toBeNull()
  })
})

describe('parseSkResult', () => {
  it.each([
    ['Cena dosiahnutá vydražením\n• Cena dosiahnutá vydražením, bola po znížení najnižšieho podania, vo výške 105.500,-€', 105500],
    ['Cena dosiahnutá vydražením. - 189,500,00 €\nÚdaj, že nebolo urobené ani najnižšie podanie: bolo', 189500],
  ])('reports the price the notice states as awarded', (text, price) => {
    expect(parseSkResult(text)).toEqual({ state: 'final', currency: 'EUR', rental: false, outcome: 'awarded', price })
  })

  it.each(['105  500,00 EUR', '105 500.50 EUR'])('reads all of "%s", not its tail', (written) => {
    expect(parseSkResult(`Cena dosiahnutá vydražením: ${written}`))
      .toMatchObject({ outcome: 'awarded', price: written.includes('.50') ? 105500.5 : 105500 })
  })

  it('reports no bid only for the sentence that says so', () => {
    expect(parseSkResult('Výska ceny dosiahnutá vydražením:\nNebolo urobené ani najnižšie podanie\nV Bratislave'))
      .toEqual({ state: 'final', currency: 'EUR', rental: false, outcome: 'no_bid', price: null })
  })

  it.each([
    ['an empty price', 'Výška ceny dosiahnutá vydražením: o,00 Eur\nK. Najnižšie podanie o,00 Eur'],
    ['another threshold sentence', 'Ak cena dosiahnutá vydražením presiahne 6 640 EUR, vydražiteľ zaplatí'],
    ['a letter inside the number', 'Cena dosiahnutá vydražením: 1O5 500,00 EUR'],
    ['a threshold sentence', 'ak cena dosiahnutá vydražením je vyššia ako 6 640 Eur'],
    ['a form label', 'Údaj, že nebolo urobené ani najnižšie podanie: bolo'],
    ['a condition', 'Ak nebolo urobené ani najnižšie podanie, licitátor dražbu skončí.'],
    ['a contradiction', 'Cena dosiahnutá vydražením: 500,00 €\nNebolo urobené ani najnižšie podanie'],
  ])('stays open on %s', (_, text) => {
    expect(parseSkResult(text)).toEqual({ state: 'pending' })
  })
})
