import { describe, expect, it, vi } from 'vitest'
import type { Auction } from '~/types/auction'
import { docToText } from '~/server/utils/extract/docx-text'
import { pravosudijeCrawler } from './index'

vi.mock('~/server/utils/extract/docx-text', () => ({
  docxToText: vi.fn(async () => null),
  docToText: vi.fn(async () => 'Procijenjena vrijednost nekretnine iznosi 45.000,00 KM.'),
}))

describe('pravosudje enrichOne', () => {
  it('reads the price from an old Word attachment', async () => {
    const auction = {
      platform: 'ba-pravosudje', country: 'ba', region: '', externalId: '1', caseNumber: '', authority: '',
      title: 'Nekretnina', address: 'Lukavac', description: null, marketValue: null,
      attachments: [{ kind: 'announcement', filename: 'Zaključak.DOC', proxyUrl: 'https://example.test/1' }],
    } as unknown as Auction

    await pravosudijeCrawler.enrichOne!(auction)

    expect(docToText).toHaveBeenCalledWith('https://example.test/1', expect.anything())
    expect(auction).toMatchObject({ marketValue: 45000, currency: 'BAM' })
  })
})
