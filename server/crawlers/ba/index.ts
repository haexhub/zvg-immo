import type { Auction, CrawlResult } from '~/types/auction'
import { createCrawlResult, type CrawlOptions, type PlatformCrawler } from '../types'
import { PLATFORM_ID, BA_WEB_BASE, COUNTRY, BA_REGIONS } from './constants'
import { fetchAllListings } from './list'
import { parseBamPrice, extractLocation } from './text'
import { parseBaFacts } from './facts'
import { pdfToText } from '~/server/utils/extract/pdf-text'
import { docToText, docxToText } from '~/server/utils/extract/docx-text'

async function crawl(_opts: CrawlOptions): Promise<CrawlResult> {
  const { auctions, total, complete } = await fetchAllListings(PLATFORM_ID)
  return createCrawlResult({
    platform: PLATFORM_ID,
    source: BA_WEB_BASE,
    country: COUNTRY,
    regions: BA_REGIONS,
    totalReported: total,
    auctions,
    complete,
  })
}

/** Shorter announcement pages only point at the attached documents. */
const STUB_LENGTH = 600

async function enrichOne(auction: Auction): Promise<void> {
  const stub = (auction.description?.length ?? 0) < STUB_LENGTH
  const applyText = (text: string | null): void => {
    if (!text) return

    if (stub) {
      const facts = parseBaFacts(text)
      if (auction.title === 'Nekretnina') auction.title = facts.title
      auction.sourceLivingAreaSqm ??= facts.livingAreaSqm
      auction.sourceLandAreaSqm ??= facts.landAreaSqm
      auction.sourceRooms ??= facts.rooms
    }
    if (auction.marketValue == null) {
      const price = parseBamPrice(text)
      if (price) {
        auction.marketValue = price.bam
        auction.currency = 'BAM'
        auction.marketValueText = price.text
      }
    }
    if (!auction.address) {
      const loc = extractLocation(text)
      if (loc) auction.address = loc
    }
    if ((auction.description?.length ?? 0) < STUB_LENGTH) {
      auction.description = [auction.description, text.slice(0, 4000).trim()].filter(Boolean).join('\n\n')
    }
  }
  const needsMoreText = () =>
    auction.marketValue == null || !auction.address || (auction.description?.length ?? 0) < STUB_LENGTH

  const identity = {
    platform: auction.platform,
    country: auction.country,
    region: auction.region,
    externalId: auction.externalId,
    caseNumber: auction.caseNumber,
    authority: auction.authority,
  }
  const capturedAt = new Date().toISOString()

  if (auction.pdfUrlUpstream) {
    applyText(await pdfToText(auction.pdfUrlUpstream, { identity, capturedAt }))
    if (!needsMoreText()) return
  }

  // pravosudje.ba attaches most documents as DOCX or old DOC rather than PDF.
  // Try them even after a PDF, because a present PDF can still be an unhelpful
  // notice while the Word file carries the valuation/address text.
  for (const { filename, proxyUrl } of auction.attachments) {
    const name = filename.toLowerCase()
    const read = name.endsWith('.docx') ? docxToText : name.endsWith('.doc') ? docToText : null
    if (!read) continue
    applyText(await read(proxyUrl, { identity, capturedAt }))
    if (!needsMoreText()) return
  }
}

export const pravosudijeCrawler: PlatformCrawler = {
  id: PLATFORM_ID,
  name: 'Portal pravosuđa BiH (Bosnien-Herzegowina)',
  baseUrl: BA_WEB_BASE,
  country: COUNTRY,
  regions: BA_REGIONS,
  crawl,
  enrichOne,
  resultsUnavailable: 'Die Gerichte veröffentlichen keine Ergebnisse auf dem Portal (Stand 31.12.2026).',
}
