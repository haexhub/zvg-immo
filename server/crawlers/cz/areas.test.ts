import { describe, expect, it } from 'vitest'
import { parseLandAreaSqm, parseLivingAreaSqm, parseRooms } from './areas'

const FLAT =
  'Bytová jednotka o započítané podlahové ploše 31,86 m2 a dispozici 1+1 je umístěna v 1. nadzemním podlaží.'
const HOUSE =
  'parc.č. 4143 zastavěná plocha a nádvoří o výměře 255m2, součástí je stavba č.p. 1636, rod.dům' +
  '-parc.č. 4144/1 zahrada o výměře 1 983 m2-parc.č. 4146 trvalý travní porost o výměře 18 m2'

describe('cz areas', () => {
  it('reads floor area and layout of a flat, but no land', () => {
    expect(parseLivingAreaSqm(FLAT)).toBe(31.86)
    expect(parseRooms(FLAT)).toBe(1)
    expect(parseLandAreaSqm(`${FLAT} Pozemek parc. č. 5 o výměře 900 m2.`)).toBeNull()
  })

  it('adds up the listed parcels once each', () => {
    expect(parseLandAreaSqm(`${HOUSE} parc.č. 4143 o výměře 255 m2`)).toBe(2256)
  })

  it('does not add up a list with an area it cannot place', () => {
    expect(parseLandAreaSqm(`dům se zahradou o výměře 218 m2 a ${HOUSE}`)).toBeNull()
  })

  it('prefers a stated total', () => {
    expect(parseLandAreaSqm(`${HOUSE}. Celková výměra pozemků je 2.300 m².`)).toBe(2300)
  })

  it('gives no plot size for shares', () => {
    expect(parseLandAreaSqm(`Spoluvlastnický podíl 1/2: ${HOUSE}`)).toBeNull()
  })

  it('ignores balcony and built-up areas', () => {
    expect(parseLivingAreaSqm('užitná plocha balkonu je 3,97 m2')).toBeNull()
    expect(parseLandAreaSqm('budova se zastavěnou plochou 120 m2')).toBeNull()
  })
})
