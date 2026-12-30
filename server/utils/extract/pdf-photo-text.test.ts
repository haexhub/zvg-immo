import { describe, expect, it } from 'vitest'
import { confidentWords, isNearGrey } from './pdf-photo-text'

const row = (level: number, conf: number, text: string) =>
  [level, 1, 1, 1, 1, 1, 0, 0, 10, 10, conf, text].join('\t')

describe('confidentWords', () => {
  it('counts recognised words, not noise', () => {
    const tsv = [
      'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext',
      row(4, -1, ''),
      row(5, 96.3, 'Bescheid'),
      row(5, 60, 'Über'),
      row(5, 59, 'unsicher'),
      row(5, 95, 'ab'),
      row(5, 95, '12345'),
    ].join('\n')
    expect(confidentWords(tsv)).toBe(2)
  })
})

describe('isNearGrey', () => {
  const ppm = (rgb: [number, number, number]) =>
    Buffer.concat([Buffer.from('P6\n10 10\n255\n'), Buffer.from(Array.from({ length: 100 }, () => rgb).flat())])

  it('tells paper and line drawings from colour pictures', () => {
    expect(isNearGrey(ppm([180, 176, 170]))).toBe(true)
    expect(isNearGrey(ppm([150, 110, 70]))).toBe(false)
  })

  it('takes a grey raster for grey', () => {
    expect(isNearGrey(Buffer.concat([Buffer.from('P5\n10 10\n255\n'), Buffer.alloc(100, 128)]))).toBe(true)
  })
})
