// Raw pixels of the rasters of a PDF, for judging what they show.

import { execFile } from 'node:child_process'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { isMostlyBlack } from './pdf-image-content'
import { imageKey, type PdfImageInfo } from './pdf-image-layout'

const exec = promisify(execFile)

// A malformed PDF can make poppler's CLI tools repeat one stderr line per
// corrupt object (seen: a single file producing >1MB of "Unknown compression
// method in flate stream" lines) — execFile's rejection captures that stderr
// verbatim into err.message, which would otherwise ride along unbounded into
// task_run_errors / the /settings status overview on every enrich failure.
const MAX_EXEC_ERROR_MESSAGE_LENGTH = 1000

export function execErrorMessage(err: unknown): string {
  const message = (err as Error).message
  if (message.length <= MAX_EXEC_ERROR_MESSAGE_LENGTH) return message
  const suffix = `… (${message.length} chars total, truncated)`
  return message.slice(0, MAX_EXEC_ERROR_MESSAGE_LENGTH - suffix.length) + suffix
}

/** Hands over the raw pixels of each image, which poppler writes without
 *  `-png`, one page at a time to bound the disk space a long scanned appraisal
 *  needs. */
export async function forEachRawImage(
  inputPath: string,
  workDir: string,
  imageList: readonly PdfImageInfo[],
  images: readonly { page: number; num: number }[],
  visit: (key: string, bytes: Buffer | null) => void,
): Promise<void> {
  for (const page of new Set(images.map((i) => i.page))) {
    const pageDir = await mkdtemp(join(workDir, 'raw-'))
    await exec('pdfimages', ['-f', String(page), '-l', String(page), '-p', inputPath, join(pageDir, 'raw')], {
      timeout: 60_000,
      maxBuffer: 10 * 1024 * 1024,
    }).catch((err) => {
      // Not a verdict on the pictures: without their pixels they stay unjudged.
      throw new Error(`pdfimages failed on page ${page}: ${execErrorMessage(err)}`)
    })
    // A run over one page numbers its files from 0, in the order of the list.
    const onPage = imageList.filter((i) => i.page === page)
    const files = await readdir(pageDir)
    for (const info of images.filter((i) => i.page === page)) {
      const index = onPage.findIndex((i) => i.num === info.num)
      const file = files.find((f) => new RegExp(`^raw-0*${page}-0*${index}\\.p[pb]m$`).test(f))
      const bytes = file ? await readFile(join(pageDir, file)).catch(() => null) : null
      visit(imageKey(info.page, info.num), bytes)
    }
    await rm(pageDir, { recursive: true, force: true })
  }
}

/** Keys of see-through layers such as watermarks: black once extracted without
 *  their soft mask, which leaves most of them clear. */
export async function transparentLayers(
  inputPath: string,
  workDir: string,
  imageList: readonly PdfImageInfo[],
  images: readonly PdfImageInfo[],
): Promise<Set<string>> {
  const masked = images.flatMap((image) => {
    const next = imageList[imageList.findIndex((i) => i.page === image.page && i.num === image.num) + 1]
    return next?.type === 'smask' && next.page === image.page ? [{ image, mask: next }] : []
  })
  const layers = new Set<string>()
  for (const page of new Set(masked.map((m) => m.image.page))) {
    const onPage = masked.filter((m) => m.image.page === page)
    const black = new Set<string>()
    await forEachRawImage(inputPath, workDir, imageList, onPage.flatMap((m) => [m.image, m.mask]), (key, bytes) => {
      if (bytes && isMostlyBlack(bytes)) black.add(key)
    // A page that cannot be read keeps its pictures, not the whole PDF from
    // delivering any.
    }).catch((err) => console.warn(`[extract/pdf-images] ${execErrorMessage(err).slice(0, 200)}`))
    for (const { image, mask } of onPage) {
      if (black.has(imageKey(page, image.num)) && black.has(imageKey(page, mask.num))) layers.add(imageKey(page, image.num))
    }
  }
  return layers
}
