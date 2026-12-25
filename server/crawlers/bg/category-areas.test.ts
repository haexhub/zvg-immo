import { describe, expect, it } from 'vitest'
import { areasForCategory } from './category-areas'

const areas = (category: string, area: number, description: string | null = null) =>
  areasForCategory({ category, area, description })

describe('areasForCategory', () => {
  it('takes the figure as floor area for units and as plot for bare land', () => {
    expect(areas('Двустаен апартамент', 56.22)).toEqual({ living: 56.22, land: null })
    expect(areas('Етаж от къща', 70)).toEqual({ living: 70, land: null })
    expect(areas('Земеделска земя', 9130)).toEqual({ living: null, land: 9130 })
  })

  it('drops an impossible flat size', () => {
    expect(areas('Тристаен апартамент', 10585)).toEqual({ living: null, land: null })
  })

  it('reads a commercial figure as the plot when the text gives it to the plot', () => {
    const text = 'ПОЗЕМЛЕН ИМОТ с идентификатор 70545.7.37, с площ от 8404 кв.м., ведно с построената в поземления имот СГРАДА със застроена площ от 1 531 кв.м.'
    expect(areas('Производствен имот', 8404, text)).toEqual({ living: null, land: 8404 })
  })

  it('reads the figure as a building when the text says built-up area', () => {
    const text = 'СГРАДА с идентификатор 72343.500.8289.2, находяща се в ПОЗЕМЛЕН ИМОТ с идентификатор 72343.500.8289, със застроена площ: 444 кв.м.'
    expect(areas('Производствен имот', 444, text)).toEqual({ living: 444, land: null })
    expect(areas('Къща с парцел', 67, 'ЖИЛИЩНА СГРАДА със застроена площ от 67 кв.м.')).toEqual({ living: 67, land: null })
  })

  it('recognises a cadastral plot extract', () => {
    const text = 'Адрес на поземления имот: село Кракра. Площ: 279.00 кв.м, трайно предназначение на територията: урбанизирана'
    expect(areas('Парцел с къща', 279, text)).toEqual({ living: null, land: 279 })
  })

  it('leaves an unexplained figure empty unless it can only be a plot', () => {
    expect(areas('Търговски имот', 620, 'Продава се имот.')).toEqual({ living: null, land: null })
    expect(areas('Парцел с къща', 80, 'Продава се имот.')).toEqual({ living: null, land: null })
    expect(areas('Парцел с къща', 730, 'Продава се имот.')).toEqual({ living: null, land: 730 })
  })
})
