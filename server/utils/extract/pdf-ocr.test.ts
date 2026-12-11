import { describe, expect, it } from 'vitest'
import { ocrLanguages, ocrPdfText } from './pdf-ocr'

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
