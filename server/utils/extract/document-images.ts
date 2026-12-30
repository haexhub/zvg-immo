import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fromBufferPromise, validateFileName, type Entry, type ZipFile } from 'yauzl'
import type { Attachment } from '~/types/auction'
import { documentImageFormat, pickDocumentImageCandidates } from './document-image-candidates'
import { detectImageExt, imageContentFilename, imageContentHash, imageSize } from './image-bytes'
import { downloadNativeImages } from './native-images'
import { extractPdfPhotos } from './pdf-images'
import { extractPdfPagePhotos } from './pdf-page-photos'
import { resolveAttachmentSource } from './pdf-text'
import { fetchPublicUrl, isPublicHost, readCappedBody } from './public-fetch'

const MAX_DOCUMENT_BYTES = 30 * 1024 * 1024
const MAX_INFLATED_BYTES = 30 * 1024 * 1024
const MIN_IMAGE_BYTES = 512
const MAX_HTML_IMAGE_URLS = 60

interface ZipEntry {
  name: string
  bytes: Buffer
}

export interface ExtractDocumentPhotosOptions {
  destDir: string
  maxPhotos?: number
  /** Crop photos out of rendered pages when no document holds one as an image. */
  cropPages?: boolean
  country?: string
  /** Called when a document or one of its images could not be fetched or read,
   *  also where other sources still deliver photos and nothing is thrown. */
  onFetchFailure?: () => void
}

function maxPhotosLimit(maxPhotos: number | undefined): number {
  return maxPhotos ?? Number.POSITIVE_INFINITY
}

function childPhotoOptions(
  opts: ExtractDocumentPhotosOptions,
  maxPhotos: number | undefined,
): ExtractDocumentPhotosOptions {
  const { destDir, onFetchFailure, country } = opts
  return { destDir, onFetchFailure, country, ...(maxPhotos == null ? {} : { maxPhotos }) }
}

async function fetchDocumentBytes(
  proxyUrl: string,
  accept: string,
  onFetchFailure?: () => void,
): Promise<Buffer | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 30_000)
  try {
    const { url, headers } = await resolveAttachmentSource(proxyUrl, accept)
    const res = await fetchPublicUrl(url, { headers, signal: controller.signal })
    if (!res.ok) {
      if (res.status === 408 || res.status === 429 || res.status >= 500) {
        throw new Error(`document fetch failed with HTTP ${res.status}`)
      }
      await res.body?.cancel().catch(() => undefined)
      onFetchFailure?.()
      return null
    }
    return await readCappedBody(res, MAX_DOCUMENT_BYTES)
  } catch (err) {
    if (err instanceof Error && /document fetch failed/.test(err.message)) throw err
    throw new Error(`document fetch failed: ${(err as Error).message}`)
  } finally {
    clearTimeout(timer)
  }
}

async function readZipEntryBytes(zip: ZipFile, entry: Entry): Promise<Buffer | null> {
  if (!entry.canDecodeFileData() || entry.isEncrypted() || entry.uncompressedSize > MAX_INFLATED_BYTES) return null
  return new Promise((resolve) => {
    zip.openReadStream(entry, (err, stream) => {
      if (err || !stream) {
        resolve(null)
        return
      }
      const chunks: Buffer[] = []
      let total = 0
      let resolved = false
      const done = (bytes: Buffer | null) => {
        if (resolved) return
        resolved = true
        resolve(bytes)
      }
      stream.on('data', (chunk: Buffer) => {
        total += chunk.length
        if (total > MAX_INFLATED_BYTES) {
          stream.destroy()
          done(null)
          return
        }
        chunks.push(chunk)
      })
      stream.on('end', () => done(Buffer.concat(chunks, total)))
      stream.on('error', () => done(null))
    })
  })
}

async function readZipEntries(buf: Buffer): Promise<ZipEntry[]> {
  let zip: ZipFile
  try {
    zip = await fromBufferPromise(buf, { lazyEntries: true, validateEntrySizes: true, strictFileNames: true })
  } catch {
    return []
  }
  const entries: ZipEntry[] = []
  try {
    for await (const entry of zip.eachEntry()) {
      if (entries.length >= 200) break
      if (entry.fileName.endsWith('/') || validateFileName(entry.fileName) !== null) continue
      const bytes = await readZipEntryBytes(zip, entry)
      if (bytes) entries.push({ name: entry.fileName, bytes })
    }
  } catch {
    entries.length = 0
  } finally {
    zip.close()
  }
  return entries
}

function isLikelyPhoto(buf: Buffer): boolean {
  if (buf.length < MIN_IMAGE_BYTES || !detectImageExt(buf)) return false
  const size = imageSize(buf)
  if (!size) return true
  if (size.width < 300 || size.height < 200) return false
  const aspect = Math.max(size.width / size.height, size.height / size.width)
  if (aspect > 6) return false
  const ratio = size.width / size.height
  const longestSide = Math.max(size.width, size.height)
  return !(longestSide < 1000 && ratio >= 0.85 && ratio <= 1.15)
}

async function writeImageBytes(entries: readonly Buffer[], opts: ExtractDocumentPhotosOptions): Promise<string[]> {
  if (entries.length === 0) return []
  await mkdir(opts.destDir, { recursive: true })
  const seen = new Set<string>()
  const written: string[] = []
  const maxPhotos = maxPhotosLimit(opts.maxPhotos)
  for (const bytes of entries) {
    if (written.length >= maxPhotos) break
    if (!isLikelyPhoto(bytes)) continue
    const ext = detectImageExt(bytes)
    if (!ext) continue
    const hash = imageContentHash(bytes)
    if (seen.has(hash)) continue
    seen.add(hash)
    const name = imageContentFilename(bytes, ext)
    await writeFile(join(opts.destDir, name), bytes)
    written.push(name)
  }
  return written
}

async function extractDocxPhotos(proxyUrl: string, opts: ExtractDocumentPhotosOptions): Promise<string[]> {
  const buf = await fetchDocumentBytes(
    proxyUrl,
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document,*/*',
    opts.onFetchFailure,
  )
  if (!buf) return []
  if (buf.length < 4 || buf.readUInt32LE(0) !== 0x04034b50) return []
  const media = (await readZipEntries(buf))
    .filter((entry) => /^word\/media\/.+\.(?:jpe?g|png|webp)$/i.test(entry.name))
    .map((entry) => entry.bytes)
  return writeImageBytes(media, opts)
}

function absoluteImageUrl(raw: string, baseUrl: string): string | null {
  if (/^https?:\/\//i.test(raw)) return raw
  if (!/^https?:\/\//i.test(baseUrl)) return null
  try {
    return new URL(raw, baseUrl).toString()
  } catch {
    return null
  }
}

export function extractHtmlImageUrls(html: string, baseUrl: string): string[] {
  const urls: string[] = []
  const add = (raw: string | undefined) => {
    if (!raw) return
    const clean = raw.trim().replace(/^['"]|['"]$/g, '')
    if (!clean || /^data:/i.test(clean)) return
    const url = absoluteImageUrl(clean, baseUrl)
    if (url && !urls.includes(url)) urls.push(url)
  }
  for (const match of html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = match[0]
    const srcset = tag.match(/\bsrcset\s*=\s*(["'])(.*?)\1/i)?.[2]
    if (srcset) {
      for (const candidate of srcset.split(',')) add(candidate.trim().split(/\s+/)[0])
    }
    add(tag.match(/\bsrc\s*=\s*(["'])(.*?)\1/i)?.[2])
  }
  return urls
}

async function publicImageUrls(urls: readonly string[]): Promise<string[]> {
  const publicHosts = new Map<string, boolean>()
  const out: string[] = []
  for (const raw of urls) {
    let url: URL
    try {
      url = new URL(raw)
    } catch {
      continue
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') continue
    const key = url.hostname.toLowerCase()
    const isPublic = publicHosts.get(key) ?? await isPublicHost(url.hostname)
    publicHosts.set(key, isPublic)
    if (isPublic) out.push(url.toString())
  }
  return out
}

async function extractHtmlPhotos(proxyUrl: string, opts: ExtractDocumentPhotosOptions): Promise<string[]> {
  const buf = await fetchDocumentBytes(proxyUrl, 'text/html,application/xhtml+xml,*/*', opts.onFetchFailure)
  if (!buf) return []
  // Bounded: every candidate is a sequential download with its own timeout.
  const urls = extractHtmlImageUrls(buf.toString('utf8'), proxyUrl).slice(0, MAX_HTML_IMAGE_URLS)
  // Pre-filter so an image on a private host is a silent skip, not a fetch
  // error that would make the whole document look transiently failed.
  // downloadNativeImages re-checks every URL and redirect hop at fetch time.
  const publicUrls = await publicImageUrls(urls)
  if (publicUrls.length === 0) return []
  const downloaded = await downloadNativeImages(publicUrls, {
    destDir: opts.destDir,
    // Unset falls back to downloadNativeImages' own default cap: unlike
    // embedded PDF/DOCX media, an HTML page can reference any number of images.
    maxImages: opts.maxPhotos,
    onFetchFailure: opts.onFetchFailure,
  })
  const photos: string[] = []
  for (const name of downloaded) {
    try {
      if (isLikelyPhoto(await readFile(join(opts.destDir, name)))) photos.push(name)
    } catch {
      // Ignore a raced/missing local file; the photo pipeline can continue
      // with other successfully downloaded images.
    }
  }
  return photos
}

export async function extractDocumentPhotos(
  attachments: readonly Attachment[],
  opts: ExtractDocumentPhotosOptions,
): Promise<string[]> {
  const candidates = pickDocumentImageCandidates(attachments)
  const photos: string[] = []
  let failed = false
  let lastError: string | null = null
  const maxPhotos = maxPhotosLimit(opts.maxPhotos)

  for (const candidate of candidates) {
    if (photos.length >= maxPhotos) break
    const remainingPhotos = Number.isFinite(maxPhotos) ? maxPhotos - photos.length : undefined
    const format = documentImageFormat(candidate)
    try {
      const found = format === 'pdf'
        ? await extractPdfPhotos(candidate.proxyUrl, childPhotoOptions(opts, remainingPhotos))
        : format === 'docx'
          ? await extractDocxPhotos(candidate.proxyUrl, childPhotoOptions(opts, remainingPhotos))
          : format === 'html'
            ? await extractHtmlPhotos(candidate.proxyUrl, childPhotoOptions(opts, remainingPhotos))
            : []
      for (const name of found) if (!photos.includes(name)) photos.push(name)
    } catch (err) {
      failed = true
      lastError = (err as Error).message
      opts.onFetchFailure?.()
    }
  }

  // Only without any other photo: the crops would repeat pictures a second
  // document already delivered in full quality. After a failed document the
  // error below has to stand, or its photos would never be tried again.
  if (photos.length === 0 && !failed && opts.cropPages) {
    for (const candidate of candidates) {
      if (documentImageFormat(candidate) !== 'pdf') continue
      if (photos.length >= maxPhotos) break
      const remainingPhotos = Number.isFinite(maxPhotos) ? maxPhotos - photos.length : undefined
      try {
        const found = await extractPdfPagePhotos(candidate.proxyUrl, childPhotoOptions(opts, remainingPhotos))
        for (const name of found) if (!photos.includes(name)) photos.push(name)
      } catch (err) {
        failed = true
        lastError = (err as Error).message
        opts.onFetchFailure?.()
      }
    }
  }

  if (photos.length === 0 && failed) {
    throw new Error(`document photo extraction failed for all ${candidates.length} candidate document(s)${lastError ? `: ${lastError}` : ''}`)
  }
  return photos
}
