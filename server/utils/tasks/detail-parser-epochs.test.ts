import { describe, expect, it } from 'vitest'
import { platforms } from '~/server/crawlers/registry'
import { DETAIL_PARSER_EPOCHS, detailParserOutdated } from './detail-parser-epochs'

const epochs = { 'zvg-portal': '2026-12-25T12:00:00Z' }

describe('detailParserOutdated', () => {
  it('is true only for details fetched before the platform changed', () => {
    expect(detailParserOutdated('zvg-portal', '2026-12-01T00:00:00Z', epochs)).toBe(true)
    expect(detailParserOutdated('zvg-portal', '2026-12-25T12:00:01Z', epochs)).toBe(false)
  })

  it('never refetches a platform without an entry', () => {
    expect(detailParserOutdated('kip', '2020-01-01T00:00:00Z', epochs)).toBe(false)
  })
})

describe('DETAIL_PARSER_EPOCHS', () => {
  it('names registered platforms with a detail step and valid times', () => {
    for (const [id, epoch] of Object.entries(DETAIL_PARSER_EPOCHS)) {
      expect(platforms.find((p) => p.id === id)?.enrichOne, id).toBeTypeOf('function')
      expect(Number.isNaN(Date.parse(epoch)), id).toBe(false)
    }
  })
})
