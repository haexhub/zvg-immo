import type { Auction } from '~/types/auction'
import { ocrPdfText } from '~/server/utils/extract/pdf-ocr'
import { COUNTRY } from './constants'
import { parseSkAnnouncement } from './facts'
import { fetchSkPdf } from './fetch'

export async function readSkDocument(url: string): Promise<string> {
  const text = await ocrPdfText(await fetchSkPdf(url), { country: COUNTRY })
  if (text == null) throw new Error(`notar.sk: unreadable document ${url}`)
  return text
}

export function applySkDocument(auction: Auction, text: string): void {
  const { municipality, district, startingBid } = parseSkAnnouncement(text)
  if (municipality) auction.address = `${municipality}, okres ${district}`
  if (startingBid) auction.startingBid = startingBid
}

export async function enrichOne(auction: Auction): Promise<void> {
  const url = auction.attachments[0]?.proxyUrl
  if (url) applySkDocument(auction, await readSkDocument(url))
}
