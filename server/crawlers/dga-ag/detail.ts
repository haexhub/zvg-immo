import { load } from 'cheerio'
import type { Attachment, Auction } from '~/types/auction'
import { findCatalogEntry, parseCatalogEntry, readCatalogPages } from './catalog'
import { BASE_URL, UA } from './constants'
import { applyDiiaDetail } from './diia'
import { getDgaAgSessionCookie } from './session'

const FETCH_TIMEOUT_MS = 20_000

function clean(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function absoluteUrl(path: string): string {
  return path.startsWith('http') ? path : `${BASE_URL}${path.startsWith('/') ? '' : '/'}${path}`
}

async function fetchDetailHtml(url: string, cookie: string | null): Promise<{ html: string; finalUrl: string }> {
  const res = await fetch(url, {
    headers: {
      Accept: 'text/html',
      'Accept-Language': 'de-DE,de;q=0.9',
      'User-Agent': UA,
      ...(cookie ? { Cookie: cookie } : {}),
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`dga-ag.de detail HTTP ${res.status} for ${url}`)
  return { html: await res.text(), finalUrl: res.url }
}

/**
 * Logged in, the page additionally renders a real "Objektunterlagen" link
 * (per-object PDF); anonymously it's just a login-prompt with no href. A
 * felogin session that expired since it was cached redirects this page back
 * to /login.html instead of erroring — detected via the final response URL
 * (not a thrown error), so one re-login and retry recovers instead of
 * silently falling back to the public view for the rest of the crawl run.
 */
async function fetchAuthenticatedDetailHtml(url: string): Promise<string> {
  // The session cookie must never leave dga-ag.de (I lots link to diia.de).
  const cookie = url.startsWith(`${BASE_URL}/`) ? await getDgaAgSessionCookie() : null
  if (!cookie) return (await fetchDetailHtml(url, null)).html
  const first = await fetchDetailHtml(url, cookie)
  if (!first.finalUrl.includes('/login.html')) return first.html
  const fresh = await getDgaAgSessionCookie({ forceRefresh: true })
  if (fresh) {
    const retry = await fetchDetailHtml(url, fresh)
    if (!retry.finalUrl.includes('/login.html')) return retry.html
  }
  // Never hand the login page to the parser (its og:title would overwrite the
  // object title) — the anonymous view still has everything but the PDF link.
  return (await fetchDetailHtml(url, null)).html
}

/** The free-text "Lage und Umfeld dieser Immobilie" paragraph isn't filled in
 *  for every object. When absent, <meta property="og:description"> falls
 *  back to a site-wide slogan rather than being omitted, so that meta tag
 *  can't be used as a presence check — the label element is. */
function extractDescription($: ReturnType<typeof load>): string | null {
  const label = $('label')
    .filter((_i, el) => $(el).text().trim() === 'Lage und Umfeld dieser Immobilie')
    .first()
  if (!label.length) return null
  const container = label.parent().clone()
  container.find('label').remove()
  return clean(container.text()) || null
}

/** The lightbox link holds the original, the <img> only a 370px preview. */
function extractPhotoUrls($: ReturnType<typeof load>): string[] {
  const srcs = $('.bs-overlay a.zoom-handle')
    .map((_i, el) => $(el).attr('href') || $(el).find('img').attr('src'))
    .get()
    .filter((src): src is string => Boolean(src))
    .map(absoluteUrl)
  return [...new Set(srcs)]
}

/** Only rendered when logged in — anonymously "Objektunterlagen" is a
 *  login-prompt div with no href. Genuinely scoped to this one object
 *  (verified live: a 40-page Energieausweis/Grundriss/Flurkarte dossier for
 *  S26-03-011 with zero mentions of any other object number), unlike the
 *  shared multi-lot catalog below. The signed URL's JWT is valid ~25h from
 *  this fetch; enrich-worker.ts downloads/archives attachments in the same
 *  run right after enrichOne, well inside that window. */
function extractObjectDocumentUrl($: ReturnType<typeof load>): string | null {
  const href = $('a[href*="/securedl/"]').first().attr('href')
  return href ? absoluteUrl(href) : null
}

/**
 * Re-fetches the object detail page live and returns a freshly-signed
 * Objektunterlagen URL — the one stored on the auction at crawl time expires
 * ~25h later, long before most visitors click the link (see
 * extractObjectDocumentUrl's comment). Used by the /api/dga-ag-document
 * redirect endpoint so the link the UI shows never goes stale.
 */
export async function fetchFreshObjectDocumentUrl(detailUrl: string): Promise<string | null> {
  const html = await fetchAuthenticatedDetailHtml(detailUrl)
  return extractObjectDocumentUrl(load(html))
}

export async function enrichOne(auction: Auction): Promise<void> {
  const url = auction.detailUrlUpstream ?? auction.detailUrl
  if (!url) return
  const html = await fetchAuthenticatedDetailHtml(url)
  if (new URL(url).hostname.endsWith('diia.de')) {
    applyDiiaDetail(auction, html)
    return
  }
  const $ = load(html)

  const title = clean($('meta[property="og:title"]').attr('content') ?? '')
  if (title) auction.title = title
  // Only overwrite when found (same convention as alo/kip/bcpea): a renamed
  // label must not wipe the description already stored for this auction.
  const description = extractDescription($)
  if (description) auction.description = description

  const photoUrls = extractPhotoUrls($)
  if (photoUrls.length > 0) {
    auction.photoUrls = photoUrls
    auction.photoCount = photoUrls.length
    auction.thumbnailUrl = auction.thumbnailUrl ?? photoUrls[0] ?? null
  }

  const attachments: Attachment[] = []

  const pdfHref = $('a[href*="user_upload/api/kataloge"]').first().attr('href')
  if (pdfHref) {
    const pdfUrl = absoluteUrl(pdfHref)
    auction.pdfUrl = pdfUrl
    auction.pdfUrlUpstream = pdfUrl
    // The linked PDF is the shared multi-lot auction catalog (deep-linked to
    // this object's page via #page=N), not a per-object Gutachten or
    // Bekanntmachung — classifyAttachment's label/filename heuristics don't
    // cover that case, so the kind is set directly. It covers every lot in the
    // catalog, not just this one — pdftotext/pdfimages have no notion of "this
    // object's pages" within it, so neither photo extraction nor LLM document
    // analysis (which would otherwise read the ~90-lot catalog's text/images
    // wholesale and risk reporting a different lot's facts) may use it. The
    // object's own gallery/description already come from the detail page
    // above; the per-object Objektunterlagen PDF below is the real document.
    attachments.push({
      kind: 'brochure',
      label: 'Katalog',
      filename: pdfUrl.split('/').pop()?.split('#')[0] || 'katalog.pdf',
      sizeBytes: null,
      fileId: auction.externalId,
      proxyUrl: pdfUrl,
      excludeFromDocumentMining: true,
    })
  }

  const objectDocumentUrl = extractObjectDocumentUrl($)
  if (objectDocumentUrl) {
    attachments.push({
      kind: 'appraisal',
      label: 'Objektunterlagen',
      filename: objectDocumentUrl.split('/').pop()?.split(/[?#]/)[0] || `${auction.externalId}.pdf`,
      sizeBytes: null,
      fileId: `${auction.externalId}-unterlagen`,
      proxyUrl: objectDocumentUrl,
    })
  }

  if (attachments.length > 0) auction.attachments = attachments
  if (auction.pdfUrl) await applyCatalogFacts(auction, auction.pdfUrl)
}

/** A missing or unreadable catalog must not discard the photos of this run. */
async function applyCatalogFacts(auction: Auction, pdfUrl: string): Promise<void> {
  try {
    const text = await readCatalogPages(pdfUrl)
    const entry = text ? findCatalogEntry(text, auction) : null
    const facts = entry ? parseCatalogEntry(entry, auction.title) : null
    if (!facts) return
    auction.description = facts.description
    if (facts.landAreaSqm) auction.sourceLandAreaSqm = facts.landAreaSqm
    if (facts.livingAreaSqm) auction.sourceLivingAreaSqm = facts.livingAreaSqm
  } catch (err) {
    console.warn(`[dga-ag] catalog unreadable for ${auction.externalId}:`, err)
  }
}
