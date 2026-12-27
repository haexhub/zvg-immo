// Fallback for PDFs without a usable image object: finds the photos on the
// rendered pages and crops them. Covers scanned brochures, where the photo is
// part of the page's raster, and photos embedded below the gallery's minimum
// size (pdf-images.ts).

import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { imageContentFilename } from './image-bytes'
import { findPictureRegions } from './page-picture'
import { execErrorMessage, type ExtractPhotosOptions } from './pdf-images'
import { fetchPdfBuffer } from './pdf-text'
import { parsePgm } from './pgm-rotate'

const exec = promisify(execFile)

/** Same bound as OCR and the page images for vision models. */
const MAX_PAGES = 20
/** Pages are fitted into a pixel box, so an untrusted MediaBox cannot blow up
 *  the bitmap. Crops are rendered larger than the page they were found on. */
const SEARCH_SCALE = 800
const CROP_FACTOR = 2.5

async function renderSearchPages(inputPath: string, workDir: string): Promise<string[]> {
  try {
    await exec(
      'pdftoppm',
      ['-gray', '-scale-to', String(SEARCH_SCALE), '-f', '1', '-l', String(MAX_PAGES), inputPath, join(workDir, 'page')],
      { timeout: 120_000, maxBuffer: 10 * 1024 * 1024 },
    )
  } catch (err) {
    // A timeout may pass next time; a document poppler cannot read never will.
    if ((err as { killed?: boolean }).killed) throw new Error(`PDF page render failed: ${execErrorMessage(err)}`)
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
  const pdf = await fetchPdfBuffer(proxyUrl)
  if (!pdf) throw new Error(`failed to fetch PDF for photo extraction: ${proxyUrl}`)
  const maxPhotos = opts.maxPhotos ?? Number.POSITIVE_INFINITY
  const workDir = await mkdtemp(join(tmpdir(), 'zvg-pdfpages-'))
  try {
    const inputPath = join(workDir, 'in.pdf')
    await writeFile(inputPath, pdf)
    const written: string[] = []
    for (const name of await renderSearchPages(inputPath, workDir)) {
      const page = parsePgm(await readFile(join(workDir, name)))
      if (!page) continue
      const pageNumber = String(Number(name.slice('page-'.length, -'.pgm'.length)))
      for (const region of findPictureRegions(page)) {
        if (written.length >= maxPhotos) return written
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
          throw new Error(`PDF photo crop failed: ${execErrorMessage(err)}`)
        }
        const bytes = await readFile(`${output}.jpg`)
        const file = imageContentFilename(bytes, 'jpg')
        if (written.includes(file)) continue
        await mkdir(opts.destDir, { recursive: true })
        await writeFile(join(opts.destDir, file), bytes)
        written.push(file)
      }
    }
    return written
  } finally {
    await rm(workDir, { recursive: true, force: true })
  }
}
