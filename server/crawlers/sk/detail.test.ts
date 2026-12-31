import { describe, expect, it, vi } from 'vitest'
import type { Auction } from '~/types/auction'
import { applySkDocument, enrichOne } from './detail'

vi.mock('~/server/utils/extract/pdf-ocr', () => ({ ocrPdfText: vi.fn(async () => null) }))
vi.mock('./fetch', () => ({ fetchSkPdf: vi.fn(async () => Buffer.from('%PDF-')) }))

const auction = () => ({ address: null, startingBid: null, title: 'Nehnuteľnosť' }) as Auction

describe('applySkDocument', () => {
  it('sets the address and the lowest bid', () => {
    const a = auction()
    applySkDocument(a, 'obec Smolník, okres Gelnica\nNajnižšie podanie: 9.464,00 €')
    expect(a).toMatchObject({ address: 'Smolník, okres Gelnica', startingBid: 9464 })
  })

  it('leaves both empty when the document states neither', () => {
    const a = auction()
    applySkDocument(a, 'Obchodné meno')
    expect(a).toMatchObject({ address: null, startingBid: null })
  })
})

describe('enrichOne', () => {
  it('finishes without facts on an unreadable scan, so extraction still gets the document', async () => {
    const a = { ...auction(), attachments: [{ proxyUrl: 'https://www.notar.sk/listina/' }] } as Auction
    await enrichOne(a)
    expect(a).toMatchObject({ address: null, startingBid: null })
  })
})
