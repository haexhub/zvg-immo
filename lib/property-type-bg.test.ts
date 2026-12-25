import { describe, expect, it } from 'vitest'
import { classifyPropertyType } from './property-type'

const id = (title: string) => classifyPropertyType(title).id

describe('Bulgarian property types', () => {
  it('classifies the portals category titles', () => {
    expect(id('Двустаен апартамент')).toBe('eigentumswohnung')
    expect(id('Етаж от къща')).toBe('eigentumswohnung')
    expect(id('Четиристаен Кючук Париж')).toBe('eigentumswohnung')
    expect(id('💥 КЪЩА ГОТОВА ЗА ЖИВЕЕНЕ! 💥')).toBe('einfamilienhaus')
    expect(id('Парцел с къща')).toBe('einfamilienhaus')
    expect(id('Земеделска земя')).toBe('land-forst')
    expect(id('Парцел')).toBe('unbebaut')
    expect(id('Паркомясто')).toBe('garage-stellplatz')
    expect(id('Производствен имот')).toBe('gewerbe')
    expect(id('Други')).toBe('sonstiges')
  })

  it('skips a share or e-auction preamble', () => {
    expect(id('1/4ид.ч. от АПАРТАМЕНТ')).toBe('eigentumswohnung')
    expect(id('1/2.ч. от КЪЩА С ПАРЦЕЛ с. Обручище')).toBe('einfamilienhaus')
    expect(id('1/2 идеална част от Лозе')).toBe('sonstiges')
    expect(id('ЕЛЕКТРОНЕН ПУБЛИЧЕН ТЪРГ на апартамент по реда на чл. 501а')).toBe('eigentumswohnung')
  })

  it('ignores the same words later in a text', () => {
    expect(id('Обявление\nпродава се апартамент с гараж')).toBe('sonstiges')
  })
})
