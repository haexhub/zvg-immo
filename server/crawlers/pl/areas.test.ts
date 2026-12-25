import { describe, expect, it } from 'vitest'
import { parseLandAreaSqm, parseLivingAreaSqm, parseRooms } from './areas'

describe('parseLandAreaSqm', () => {
  it.each([
    ['Nieruchomość gruntowa o łącznej powierzchni 0,05 ha', 500],
    ['działka rolna nr 144 o pow.2.49 ha jako grunt', 24900],
    ['Nieruchomość gruntowa, działka nr 568 o pow, 2,0393 ha', 20393],
    ['Powierzchnia działki 39/6 wynosi 1325 mkw., zaś powierzchnia zabudowy budynku to 116mkw.', 1325],
    ['nieruchomość gruntowa, działka o powierzchni 15 200 m², wykazuje', 15200],
    ['działka nr 127/1 o łącznej powierzchni 8.698 m2 w tym użytki rolne o powierzchni 3.625 m2', 8698],
    ['działka nr 21 o powierzchni 1752 m2 oraz działki o łącznej powierzchni 5467 m2', 5467],
  ])('reads %s', (text, sqm) => {
    expect(parseLandAreaSqm(text)).toBe(sqm)
  })

  it.each([
    'lokal mieszkalny nr 4 położony na działce nr 426/3 o powierzchni 279 m²',
    'udział 1/2 w nieruchomości - działka nr 115/2 o pow. 3,2002 ha',
    'działka nr 70/8 o pow. 0,0405 ha oraz działka nr 70/9 o pow. 0,6558 ha',
    'działka zabudowana budynkiem o powierzchni zabudowy 84 m2',
    'budynek o powierzchni 120 m2',
  ])('leaves %s empty', (text) => {
    expect(parseLandAreaSqm(text)).toBeNull()
  })

  it('prefers the figure named in the title', () => {
    expect(parseLandAreaSqm('działka o pow. 0,0666ha', 'działka o pow. 0,0666ha, w części o pow. 366 m2')).toBe(666)
  })
})

describe('parseLivingAreaSqm', () => {
  it.each([
    ['lokal mieszkalny nr 35 o powierzchni 52,91 m², znajdujący się', 52.91],
    ['Powierzchnia użytkowa lokalu mieszkalnego wynosi 44,9m2. Piwnica o powierzchni 4m2.', 44.9],
    ['dom, o powierzchni zabudowy 86 m2 i użytkowej 134,5m2', null],
    ['dom o powierzchni zabudowy 86 m2 i powierzchni użytkowej 134,5m2', 134.5],
  ])('reads %s', (text, sqm) => {
    expect(parseLivingAreaSqm(text)).toBe(sqm)
  })

  it('ignores non-residential units and outbuildings', () => {
    expect(parseLivingAreaSqm('lokal niemieszkalny (garaż podziemny) posiada pow. użyt. 4 518,00 m2')).toBeNull()
    expect(parseLivingAreaSqm('dom oraz budynek gospodarczy o powierzchni użytkowej 22 m2')).toBeNull()
  })
})

describe('parseRooms', () => {
  it('reads figures and number words', () => {
    expect(parseRooms('lokal mieszkalny 43,50 mkw, dwa pokoje')).toBe(2)
    expect(parseRooms('mieszkanie trzypokojowe', 'trzypokojowe z kuchnią')).toBe(3)
  })

  it('stays empty when counts differ', () => {
    expect(parseRooms('dom: 2 pokoje na parterze i 3 pokoje na piętrze')).toBeNull()
  })
})
