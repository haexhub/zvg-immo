import { describe, expect, it } from 'vitest'
import { parseFrLandArea, parseFrLivingArea, parseFrRooms } from './areas'

describe('parseFrLivingArea', () => {
  it.each([
    ['de 63,50 m², au rez-de-chaussée, comprenant : entrée', 63.5],
    ["d'une superficie habitable de 103,98 m², comprenant", 103.98],
    ['Un appartement de 41,92 m² au 1er étage', 41.92],
    ['surface loi Carrez : 58,89 m2', 58.89],
    ['surface Carrez de 58,89 m2', 58.89],
  ])('reads %s', (text, expected) => {
    expect(parseFrLivingArea(text)).toBe(expected)
  })

  it('ignores annex and plot sizes', () => {
    expect(parseFrLivingArea('terrasse de 18,61 m²')).toBeNull()
    expect(parseFrLivingArea('en rénovation, sur un terrain de 7.325 m²')).toBeNull()
  })
})

describe('parseFrLandArea', () => {
  it('reads cadastral and metric figures when they agree', () => {
    expect(parseFrLandArea('contenance de 5a 20ca')).toBe(520)
    expect(parseFrLandArea('sur un terrain de 7.325 m², cadastré pour 73a 25ca')).toBe(7325)
    expect(parseFrLandArea('pour 1ha 02a 10ca')).toBe(10210)
    expect(parseFrLandArea('contenance totale de 1ha 14a et 46ca')).toBe(11446)
    expect(parseFrLandArea('de 00 hectare 13 ares 13 centiares')).toBe(1313)
  })

  it('stays empty for several parcels or a share', () => {
    expect(parseFrLandArea('AB 1 pour 5a 20ca et AB 2 pour 1a 10ca')).toBeNull()
    expect(parseFrLandArea('la moitié indivise d’un terrain de 500 m²')).toBeNull()
  })
})

describe('parseFrRooms', () => {
  it.each([
    ['au 4ème étage, de type T1, comprenant : pièce principale', 1],
    ['au 2ème étage, de type 3 Terrasse', 3],
    ['de 66 m², de quatre pièces principales, comprenant', 4],
    ['de 33,17 m², de deux pièces, comprenant : chambre', 2],
    ['type 5/6 pièces', null],
    ['comprenant : au sous-sol, deux remises de trois pièces', null],
  ])('reads %s', (text, expected) => {
    expect(parseFrRooms(text)).toBe(expected)
  })
})
