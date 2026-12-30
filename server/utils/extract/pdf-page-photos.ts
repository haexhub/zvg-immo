// Fallback for PDFs without a usable image object: finds the photos on the
// rendered pages and crops them. Covers scanned brochures, where the photo is
// part of the page's raster, and photos embedded below the gallery's minimum
// size (pdf-images.ts).

import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { imageContentFilename, imageContentHash } from './image-bytes'
import { findPictureRegions } from './page-picture'
import { execErrorMessage, type ExtractPhotosOptions } from './pdf-images'
import { ocrLanguages } from './pdf-ocr'
import { countImageWords, TEXT_PAGE_WORDS } from './pdf-photo-text'
import { fetchPdfBuffer } from './pdf-text'
import { parsePgm } from './pgm-rotate'

const exec = promisify(execFile)

/** Same bound as OCR and the page images for vision models. */
const MAX_PAGES = 20
const MAX_CROPS = 30
/** Pages are fitted into a pixel box, so an untrusted MediaBox cannot blow up
 *  the bitmap. Crops are rendered larger than the page they were found on. */
const SEARCH_SCALE = 800
const CROP_FACTOR = 2.5

/** One document at a time process-wide: enrich works on several auctions at
 *  once and the host has little memory to spare. */
let queue: Promise<unknown> = Promise.resolve()
function serialize<T>(run: () => Promise<T>): Promise<T> {
  const next = queue.then(run, run)
  queue = next.catch(() => undefined)
  return next
}

/** Whether poppler itself gave up on the document (it exits with 2 when it
 *  cannot write its output). Timeouts, kills and spawn errors may pass. */
function documentUnreadable(err: unknown): boolean {
  const { code, signal } = err as { code?: unknown; signal?: unknown }
  return typeof code === 'number' && code !== 2 && !signal
}

async function renderSearchPages(inputPath: string, workDir: string): Promise<string[]> {
  try {
    await exec(
      'pdftoppm',
      ['-gray', '-scale-to', String(SEARCH_SCALE), '-f', '1', '-l', String(MAX_PAGES), inputPath, join(workDir, 'page')],
      { timeout: 120_000, maxBuffer: 10 * 1024 * 1024 },
    )
  } catch (err) {
    if (!documentUnreadable(err)) throw new Error(`PDF page render failed: ${execErrorMessage(err)}`)
    console.warn(`[extract/pdf-page-photos] unreadable pages: ${execErrorMessage(err).slice(0, 200)}`)
  }
  const pageNumber = (name: string) => Number(/^page-(\d+)\.pgm$/.exec(name)?.[1])
  return (await readdir(workDir))
    .filter((name) => /^page-\d+\.pgm$/.test(name))
    .sort((a, b) => pageNumber(a) - pageNumber(b))
}

/** Crops the photos printed on the PDF's first pages into `destDir`, in page
 *  order, and returns their filenames. */
export async function extractPdfPagePhotos(proxyUrl: string, opts: ExtractPhotosOptions): Promise<string[]> {
  return serialize(async () => {
    // Fetched in turn, so waiting documents do not pile up in memory.
    const pdf = await fetchPdfBuffer(proxyUrl)
    if (!pdf) throw new Error(`failed to fetch PDF for photo extraction: ${proxyUrl}`)
    return cropPagePhotos(pdf, opts)
  })
}

async function cropPagePhotos(pdf: Buffer, opts: ExtractPhotosOptions): Promise<string[]> {
  const maxPhotos = opts.maxPhotos ?? MAX_CROPS
  let attempts = 0
  const workDir = await mkdtemp(join(tmpdir(), 'zvg-pdfpages-'))
  try {
    const inputPath = join(workDir, 'in.pdf')
    await writeFile(inputPath, pdf)
    const written: string[] = []
    let cropError: string | null = null
    for (const name of await renderSearchPages(inputPath, workDir)) {
      const page = parsePgm(await readFile(join(workDir, name)))
      if (!page) continue
      const pageNumber = String(Number(name.slice('page-'.length, -'.pgm'.length)))
      for (const region of findPictureRegions(page)) {
        if (written.length >= maxPhotos || attempts++ >= MAX_CROPS) break
        const crop = [region.left, region.top, region.width, region.height].map((v) => String(Math.round(v * CROP_FACTOR)))
        const output = join(workDir, 'crop')
        try {
          await exec(
            'pdftoppm',
            [
              '-jpeg', '-jpegopt', 'quality=85', '-scale-to', String(SEARCH_SCALE * CROP_FACTOR),
              '-f', pageNumber, '-l', pageNumber, '-singlefile',
              '-x', crop[0]!, '-y', crop[1]!, '-W', crop[2]!, '-H', crop[3]!,
              inputPath, output,
            ],
            { timeout: 30_000, maxBuffer: 10 * 1024 * 1024 },
          )
        } catch (err) {
          cropError = execErrorMessage(err)
          continue
        }
        const bytes = await readFile(`${output}.jpg`)
        const file = imageContentFilename(bytes, 'jpg')
        if (written.includes(file)) continue
        // A photographed document page on a white sheet is a region too.
        const words = await countImageWords(`${output}.jpg`, ocrLanguages(opts.country), imageContentHash(bytes))
        if (words != null && words >= TEXT_PAGE_WORDS) continue
        await mkdir(opts.destDir, { recursive: true })
        await writeFile(join(opts.destDir, file), bytes)
        written.push(file)
      }
    }
    if (written.length === 0 && cropError) throw new Error(`PDF photo crop failed: ${cropError}`)
    return written
  } finally {
    await rm(workDir, { recursive: true, force: true })
  }
}
