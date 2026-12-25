import { describe, expect, it } from 'vitest'
import { parseFiFacts } from './facts'

const living = (text: string) => parseFiFacts('Asunnot', text).sourceLivingAreaSqm
const land = (text: string) => parseFiFacts('Tontit, maa- ja metsätilat', text).sourceLandAreaSqm

describe('parseFiFacts', () => {
  it('reads living area and rooms from apartment shorthand', () => {
    expect(parseFiFacts('Asunnot', 'Ulosmitattu asunto-osake 3h+k (72 m²) Kangasvuoressa')).toEqual({
      sourceLivingAreaSqm: 72,
      sourceLandAreaSqm: null,
      sourceRooms: 3,
    })
    expect(living('rivitalohuoneisto, 4 h + k + s, 97 m2 Joroisissa.')).toBe(97)
    expect(living('huoneiston A5 (30,5 m² 1h+kk) hallintaan')).toBe(30.5)
    expect(living('3h+k\n80 m2')).toBe(80)
    expect(living('Asuinpinta-ala: Huoneistoala 77,50 m2, ei tarkistusmitattu.')).toBe(77.5)
    expect(living('PARVEKKEELLINEN KERROSTALOKAKSIO 53,5 m² METSÄPELLOSSA')).toBe(53.5)
    expect(parseFiFacts('Asunnot', 'kerrostalokolmio Kontulassa').sourceRooms).toBe(3)
  })

  it('reads plot sizes in hectares and square metres', () => {
    expect(land('Ulosmitattu kiinteistö (0,3790 ha) rakennuksineen')).toBe(3790)
    expect(land('Kiinteistön pinta-ala on noin 0,52 hehtaaria.\nfastighet om ca 0,52 hektar')).toBe(5200)
    expect(land('kiinteistö Storskog, yhteensä n. 0,45 ha, josta peltomaata n. 0,27 ha.')).toBe(4500)
    expect(land('Ulosmitattu 17,557 ha metsä- ja peltokiinteistö')).toBe(175570)
    expect(land('Omakotitalokiinteistö 2 000 m² Nahkelassa')).toBe(2000)
    expect(land('Kiinteistön pinta-ala 1461 m², jolla sijaitsee omakotitalo.')).toBe(1461)
  })

  it('takes no size where the figure is ambiguous or belongs to a share', () => {
    expect(land('kaksi kiinteistöä: kiinteistö 2,0 ha ja kiinteistö 3,0 ha')).toBeNull()
    expect(land('määräosa 37/135 kiinteistöstä, kiinteistön pinta-ala 2 ha')).toBeNull()
    expect(living('rivitalokolmio (60,5 m²). Utmätt lägenhet (65 m²)')).toBeNull()
    expect(parseFiFacts('Liike- ja toimitilat', 'liikehuoneisto 377 m²').sourceLivingAreaSqm).toBeNull()
  })
})
