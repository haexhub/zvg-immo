import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchResult } from './result'
import { skNoticePage } from './test-fixtures'

const ocr = vi.hoisted(() => vi.fn())
vi.mock('~/server/utils/extract/pdf-ocr', () => ({ ocrPdfText: ocr }))

const REF = { externalId: 'a1', detailUrl: 'https://www.notar.sk/drazby/drazba?actId=a1' }
const final = { state: 'final', currency: 'EUR', rental: false }
const RESULT = 'Oznámenie o výsledku dražby'

/** The announcement links to the given follow-up notices. */
function stubRegister(followUps: Record<string, { type: string; opensAt?: string }>) {
  const fetch = vi.fn(async (url: string) => {
    if (url.includes('/listina/')) return new Response('%PDF-1.4')
    const id = /actId=(\w+)/.exec(url)![1]!
    return new Response(skNoticePage(id === 'a1' ? { related: Object.keys(followUps) } : followUps[id]))
  })
  vi.stubGlobal('fetch', fetch)
}

describe('fetchResult', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    ocr.mockReset()
  })

  it('waits while the register has no follow-up notice', async () => {
    stubRegister({})
    expect(await fetchResult(REF)).toEqual({ state: 'pending' })
  })

  it('reads the price from the scanned result notice', async () => {
    stubRegister({ r1: { type: RESULT } })
    ocr.mockResolvedValue('Cena dosiahnutá vydražením: 500,00 €')
    expect(await fetchResult(REF)).toEqual({ ...final, outcome: 'awarded', price: 500 })
    expect(ocr).toHaveBeenCalledWith(Buffer.from('%PDF-1.4'), { country: 'sk' })
  })

  it.each(['upustení od', 'zmarení', 'neplatnosti'])('reports cancelled for a notice of %s', async (word) => {
    stubRegister({ r1: { type: RESULT }, x1: { type: `Oznámenie o ${word} dražby` } })
    expect(await fetchResult(REF)).toEqual({ ...final, outcome: 'cancelled', price: null })
    expect(ocr).not.toHaveBeenCalled()
  })

  it('ignores the result of a round on another day', async () => {
    stubRegister({ r1: { type: RESULT, opensAt: '15.02.2027 11:00:00' } })
    expect(await fetchResult(REF)).toEqual({ state: 'pending' })
  })

  it('fails instead of guessing when the scan cannot be read', async () => {
    stubRegister({ r1: { type: RESULT } })
    ocr.mockResolvedValue(null)
    await expect(fetchResult(REF)).rejects.toThrow(/unreadable/)
  })
})
