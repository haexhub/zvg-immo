// OCR for PDFs without a text layer (scans, "Print To PDF" with outlined
// glyphs). Rasterizes pages with poppler's `pdftoppm` and recognizes them with
// the `tesseract` binary — both run inside the app image, no sidecar needed.
//
// Why: the Abacus provider drops images, so a scanned Gutachten reached its
// model as nothing at all (see llmProviderReadsImages). Handing it the OCR
// text instead gives it the document's facts. Only used for providers that
// cannot read images; a vision model reads the page images directly.
//
// Unavailable tesseract (dev machines, a language pack that is not installed)
// resolves to null and callers keep their previous behaviour. This step must
// never be able to break extraction.

import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { encodePgm, parsePgm, rotatePgm } from './pgm-rotate'

const exec = promisify(execFile)
const CACHE_DIR = join(process.cwd(), '.cache_zvg', 'ocr')

/** Same bound as the page images for vision models (pdf-render.ts); a
 *  Gutachten's facts sit on its first pages and appendices add little. */
export const MAX_OCR_PAGES = 20
/** Fit every page into this pixel box rather than a fixed DPI, so the bitmap
 *  cannot follow an untrusted MediaBox. 1700 px is ~200 dpi on A4, where
 *  tesseract reads small print reliably. */
const OCR_SCALE_TO = '1700'
const RENDER_TIMEOUT_MS = 120_000
const PAGE_TIMEOUT_MS = 90_000
const OSD_TIMEOUT_MS = 30_000
/** Tesseract's own rule of thumb: below this the orientation guess is noise. */
const MIN_ORIENTATION_CONFIDENCE = 2
/** Less than this after OCR is noise, not a document. */
const MIN_OCR_CHARS = 50

/** Tesseract language per crawled country, besides the always-added English
 *  (company names, units, boilerplate). Packs are installed in the Dockerfile;
 *  gr has none (Alpine only ships ancient Greek), so it reads as English. */
const COUNTRY_LANGUAGES: Record<string, string[]> = {
  de: ['deu'], at: ['deu'], se: ['swe'], dk: ['dan'], fi: ['fin'], fr: ['fra'],
  ca: ['fra'], cz: ['ces'], pl: ['pol'], pt: ['por'], hu: ['hun'], gr: [],
  bg: ['bul'], ee: ['est'], lv: ['lav'], lt: ['lit'], si: ['slv'], is: ['isl'],
  ba: ['hrv'], hr: ['hrv'], sk: ['slk'], ro: ['ron'], gb: [], us: [],
}

export function ocrLanguages(country: string | null | undefined): string {
  const own = COUNTRY_LANGUAGES[(country ?? '').toLowerCase()] ?? []
  return [...own, 'eng'].join('+')
}

/** One conversion at a time process-wide: tesseract saturates a core and the
 *  reprocess pool runs several auctions in parallel on a small host. */
let queue: Promise<unknown> = Promise.resolve()
function serialize<T>(run: () => Promise<T>): Promise<T> {
  const next = queue.then(run, run)
  queue = next.catch(() => undefined)
  return next
}

let tesseractMissing = false

async function readCache(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8')
  } catch {
    return null
  }
}

async function writeCache(path: string, text: string): Promise<void> {
  try {
    await mkdir(CACHE_DIR, { recursive: true })
    const tmp = `${path}.${randomUUID()}.tmp`
    await writeFile(tmp, text)
    await rename(tmp, path)
  } catch (err) {
    console.warn(`[ocr] could not write cache: ${(err as Error).message}`)
  }
}

/** Degrees to rotate a page clockwise to make its text upright, from
 *  tesseract's orientation detection (needs the `osd` data; 0 when it is
 *  missing, the page has too little text or the guess is not confident). */
export function parseOsdRotation(output: string): 0 | 90 | 180 | 270 {
  const rotate = Number(output.match(/^Rotate:\s*(\d+)/m)?.[1])
  const confidence = Number(output.match(/^Orientation confidence:\s*([\d.]+)/m)?.[1])
  if (!(confidence >= MIN_ORIENTATION_CONFIDENCE)) return 0
  return rotate === 90 || rotate === 180 || rotate === 270 ? rotate : 0
}

/** Scans arrive upside down or sideways (bcpea/94086 is rotated 180°) and
 *  tesseract then returns confident-looking noise instead of nothing, so turn
 *  the page upright first. Rewrites the PGM in place; never throws. */
async function uprightPage(imagePath: string): Promise<void> {
  try {
    const { stdout } = await exec('tesseract', [imagePath, 'stdout', '--psm', '0', '-l', 'osd'], {
      timeout: OSD_TIMEOUT_MS,
      env: { ...process.env, OMP_THREAD_LIMIT: '1' },
    }).catch((err: { stdout?: string }) => ({ stdout: err.stdout ?? '' }))
    const degrees = parseOsdRotation(stdout)
    if (degrees === 0) return
    const image = parsePgm(await readFile(imagePath))
    if (!image) return
    const rotatedPath = `${imagePath}.${randomUUID()}.tmp`
    await writeFile(rotatedPath, encodePgm(rotatePgm(image, degrees)))
    await rename(rotatedPath, imagePath)
  } catch {
    // Orientation is a best effort: recognize the page as rendered.
  }
}

async function recognizePage(imagePath: string, languages: string): Promise<string> {
  const { stdout } = await exec('tesseract', [imagePath, 'stdout', '-l', languages, '--psm', '3'], {
    timeout: PAGE_TIMEOUT_MS,
    maxBuffer: 16 * 1024 * 1024,
    // Measured ~3x faster per page than the default: tesseract's OpenMP
    // threads fight each other (and the app) for cores.
    env: { ...process.env, OMP_THREAD_LIMIT: '1' },
  })
  return stdout
}

/**
 * Text of a scanned PDF's first MAX_OCR_PAGES pages, or null when OCR is
 * unavailable, fails or finds nothing readable. Cached on disk by content hash
 * and language set, so a forced reprocess never pays for it twice.
 */
export async function ocrPdfText(
  pdf: Buffer,
  opts: { country?: string | null; maxPages?: number } = {},
): Promise<string | null> {
  if (tesseractMissing) return null
  const languages = ocrLanguages(opts.country)
  const maxPages = opts.maxPages ?? MAX_OCR_PAGES
  const key = createHash('sha256').update(pdf).update(`v2:${languages}:${maxPages}`).digest('hex')
  const cachePath = join(CACHE_DIR, `${key}.txt`)
  const cached = await readCache(cachePath)
  if (cached != null) return cached.trim().length >= MIN_OCR_CHARS ? cached : null

  return serialize(async () => {
    const dir = await mkdtemp(join(tmpdir(), `pdf-ocr-${randomUUID()}-`))
    try {
      const pdfPath = join(dir, 'in.pdf')
      await writeFile(pdfPath, pdf)
      await exec(
        'pdftoppm',
        ['-gray', '-scale-to', OCR_SCALE_TO, '-f', '1', '-l', String(maxPages), pdfPath, join(dir, 'page')],
        { timeout: RENDER_TIMEOUT_MS },
      )
      const pages = (await readdir(dir))
        .filter((name) => /^page-\d+\.pgm$/.test(name))
        .sort((a, b) => Number(a.match(/^page-(\d+)\.pgm$/)![1]) - Number(b.match(/^page-(\d+)\.pgm$/)![1]))
      let language = languages
      const texts: string[] = []
      for (const name of pages) {
        const pageNumber = Number(name.match(/^page-(\d+)\.pgm$/)![1])
        let text: string
        await uprightPage(join(dir, name))
        try {
          text = await recognizePage(join(dir, name), language)
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code === 'ENOENT') throw err
          // A missing language pack must not cost the document: retry with
          // English alone, which the image always ships.
          if (language === 'eng') throw err
          console.warn(`[ocr] ${language} failed (${(err as Error).message.split('\n')[0]}), retrying with eng`)
          language = 'eng'
          text = await recognizePage(join(dir, name), language)
        }
        if (text.trim()) texts.push(`--- Seite ${pageNumber} ---\n${text.trim()}`)
      }
      const result = texts.join('\n\n')
      if (result.length < MIN_OCR_CHARS) return null
      await writeCache(cachePath, result)
      return result
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        tesseractMissing = true
        console.warn('[ocr] tesseract/pdftoppm not installed — OCR disabled for this process')
      } else {
        console.warn(`[ocr] failed: ${(err as Error).message.split('\n')[0]}`)
      }
      return null
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
}
