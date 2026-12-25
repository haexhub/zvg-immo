import { describe, expect, it } from 'vitest'
import { parseLvNotice } from './facts'

// Sale notices trimmed from live lots, names removed.
describe('parseLvNotice', () => {
  it('reads area and rooms of a flat, ignoring the common-property share', () => {
    const notice =
      'Nekustamais īpašums sastāv no 2-istabu dzīvokļa īpašuma ar kopējo platību 31,7kvm, kā arī pie dzīvokļa īpašuma piederošo 313/2947 domājamās daļas no būves un zemes.'
    expect(parseLvNotice(notice)).toEqual({ kind: 'Dzīvoklis', livingAreaSqm: 31.7, landAreaSqm: null, rooms: 2 })
  })

  it('accepts the portal\'s bare "m" for square metres', () => {
    const notice = 'Nekustamais īpašums sastāv no dzīvokļa ar kopējo platību 46,4 m un kopīpašuma 464/23322 domājamām daļām.'
    expect(parseLvNotice(notice).livingAreaSqm).toBe(46.4)
  })

  it('reads a plot, without taking the building on it for land', () => {
    const notice =
      'Īpašums, kas sastāv no zemes vienības 0,1863 ha platībā (zemes vienības kadastra apzīmējums 9401 004 0168) un būves ar platību 120 m2. Izsoles sākumcena 5538 EUR.'
    expect(parseLvNotice(notice)).toEqual({ kind: 'Zemes gabals ar ēkām', livingAreaSqm: null, landAreaSqm: 1863, rooms: null })
  })

  it('adds up several parcels and reads the house on them', () => {
    const notice =
      'Nekustamais īpašums sastāv no zemes gabala ar kadastra apzīmējumu 8872 006 0014 un kopējo platību 1,55ha, zemes gabala ar kadastra apzīmējumu 8872 006 0139 un kopējo platību 0,83ha, dzīvojamās mājas ar kadastra apzīmējumu 8872 006 0014 001 ar kopējo platību 120,5 m2.'
    expect(parseLvNotice(notice)).toEqual({ kind: 'Dzīvojamā māja', livingAreaSqm: 120.5, landAreaSqm: 23800, rooms: null })
  })

  it('leaves areas empty when only a share is sold', () => {
    const notice = 'Pārdod 1/2 domājamo daļu no nekustamā īpašuma, kas sastāv no zemes gabala 5100 kv.m. platībā.'
    expect(parseLvNotice(notice).landAreaSqm).toBeNull()
  })

  it('claims nothing for a package of several units', () => {
    const notice = 'Nekustamais īpašums sastāv no 43 atsevišķiem īpašumiem ar 47 880,3 m2 kopējo platību, tostarp dzīvokļi.'
    expect(parseLvNotice(notice)).toEqual({ kind: null, livingAreaSqm: null, landAreaSqm: null, rooms: null })
  })
})
