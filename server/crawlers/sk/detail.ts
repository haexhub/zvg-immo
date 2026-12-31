import type { Auction } from '~/types/auction'
import { ocrPdfText } from '~/server/utils/extract/pdf-ocr'
import { COUNTRY } from './constants'
import { parseSkAnnouncement } from './facts'
import { fetchSkPdf } from './fetch'

/** Null when the scan cannot be read. */
export async function readSkDocument(url: string): Promise<string | null> {
  return ocrPdfText(await fetchSkPdf(url), { country: COUNTRY })
}

export function applySkDocument(auction: Auction, text: string): void {
  const { municipality, district, startingBid } = parseSkAnnouncement(text)
  if (municipality) auction.address = `${municipality}, okres ${district}`
  if (startingBid) auction.startingBid = startingBid
}

export async function enrichOne(auction: Auction): Promise<void> {
  const url = auction.attachments[0]?.proxyUrl
  if (!url) return
  const text = await readSkDocument(url)
  // Not an error: a failed detail fetch would keep the document from the
  // extraction, and a model that reads images can still use it.
  if (text == null) console.warn(`[sk] unreadable document ${url}`)
  else applySkDocument(auction, text)
}
