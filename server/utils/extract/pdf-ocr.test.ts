import { describe, expect, it } from 'vitest'
import { ocrLanguages, ocrPdfText, parseOsdRotation } from './pdf-ocr'

describe('ocrLanguages', () => {
  it.each([
    ['se', 'swe+eng'],
    ['SE', 'swe+eng'],
    ['de', 'deu+eng'],
    ['at', 'deu+eng'],
    ['bg', 'bul+eng'],
  ])('reads %s as %s', (country, expected) => {
    expect(ocrLanguages(country)).toBe(expected)
  })

  it.each([['gb'], ['us'], ['gr'], ['zz'], [null], [undefined]])('falls back to English for %s', (country) => {
    expect(ocrLanguages(country)).toBe('eng')
  })
})

describe('ocrPdfText', () => {
  it('resolves to null instead of throwing for bytes that are not a PDF', async () => {
    await expect(ocrPdfText(Buffer.from('not a pdf'), { country: 'se' })).resolves.toBeNull()
  })
})

describe('parseOsdRotation', () => {
  const osd = (rotate: number, confidence: number) =>
    `Page number: 0\nOrientation in degrees: ${(360 - rotate) % 360}\nRotate: ${rotate}\nOrientation confidence: ${confidence}\nScript: Cyrillic\n`

  it.each([[90], [180], [270]])('returns the clockwise rotation %i', (rotate) => {
    expect(parseOsdRotation(osd(rotate, 22.39))).toBe(rotate)
  })

  it('ignores an upright page, a weak guess and unparsable output', () => {
    expect(parseOsdRotation(osd(0, 15))).toBe(0)
    expect(parseOsdRotation(osd(180, 1.2))).toBe(0)
    expect(parseOsdRotation('Error opening data file osd.traineddata')).toBe(0)
    expect(parseOsdRotation('')).toBe(0)
  })
})
