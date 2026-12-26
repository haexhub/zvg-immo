import { describe, expect, it } from 'vitest'
import { addressLines } from './address-lines'

describe('addressLines', () => {
  it.each([
    ['An der Landstraße 200, 21481 Lauenburg', 'An der Landstraße 200', '21481 Lauenburg'],
    ['Bergsgatan 43, 813 32 Hofors', 'Bergsgatan 43', '813 32 Hofors'],
    ['ul. Prosta 1, m. 5, 00-950 Warszawa', 'ul. Prosta 1, m. 5', '00-950 Warszawa'],
    ['Norra Marmaberget 1, 3, 5/Södra 2, 4, 826 66 Marmaverken', 'Norra Marmaberget 1, 3, 5/Södra 2, 4', '826 66 Marmaverken'],
  ])('splits before the postcode: %s', (address, first, second) => {
    expect(addressLines(address)).toEqual([first, second])
  })

  it('splits at the first comma without a postcode', () => {
    expect(addressLines('Stadt Pomorie, Str. Knyaz 1, Bulgarien')).toEqual(['Stadt Pomorie', 'Str. Knyaz 1, Bulgarien'])
  })

  it('does not take an area for a postcode', () => {
    expect(addressLines('Einfamilienhaus, Garage, 1220 m² Grundstück')).toEqual(['Einfamilienhaus', 'Garage, 1220 m² Grundstück'])
    expect(addressLines('Hauptstr. 1, 12345 Marburg')).toEqual(['Hauptstr. 1', '12345 Marburg'])
  })

  it('leaves the second line empty without a comma', () => {
    expect(addressLines(' Lauenburg ')).toEqual(['Lauenburg', ''])
  })
})
