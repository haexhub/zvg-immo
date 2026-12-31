// Extracts useful gallery images embedded in a Gutachten/Exposé PDF via
// poppler's `pdfimages`: property photos, floor plans, site plans and maps.
// Fragmented image tiles are recomposed from `pdftohtml` layout coordinates and
// `pdftoppm` crops, so maps/plans stay visible as complete images instead of
// broken snippets. Filters out junk: too-small icons, masks, extreme aspect
// ratios, and logos that repeat across pages. Results are written to
// .cache_zvg/images/<platform>/<id>/ as content-addressed image files and the
// list of filenames is returned for the extraction cache.

import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { promisify } from 'node:util'
import { fetchPdfBuffer } from './pdf-text'
import { imageContentHash } from './image-bytes'
import { isPhotographic, isScanForeground } from './pdf-image-content'
import { countImageWords, isNearGrey, TEXT_PAGE_WORDS } from './pdf-photo-text'
import { ocrLanguages } from './pdf-ocr'
import {
  findFragmentedImageClusters,
  imageKey,
  parseImageLayoutXml,
  parseImageList,
  type PdfImageCluster,
  type PdfImageInfo,
  type PdfImagePageLayout,
} from './pdf-image-layout'

export * from './pdf-image-layout'

const exec = promisify(execFile)

const PDF_LAYOUT_ZOOM = 1.5
const PDF_LAYOUT_RENDER_DPI = String(Math.round(72 * PDF_LAYOUT_ZOOM))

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

export const DEFAULT_FILTER = {
  minWidth: 400,
  minHeight: 300,
  /** Reject panoramic strips and sidebar banners. */
  maxAspectRatio: 6,
  /** Near-square smallish images (typical letterhead crests / state coats of
   *  arms) — they pass the dimension filter but are essentially never the
   *  property photos we want. Real photos shot with a camera are nearly
   *  always rectangular (4:3 or 3:2). */
  squareThreshold: 1000,
  squareAspectMin: 0.85,
  squareAspectMax: 1.15,
} as const

export interface ImageFilterOptions {
  minWidth?: number
  minHeight?: number
  maxAspectRatio?: number
  squareThreshold?: number
  squareAspectMin?: number
  squareAspectMax?: number
}

/**
 * Apply size and aspect-ratio filters. Masks, small/elongated rasters,
 * near-square smallish images (typical letterhead crests) and the colour layers
 * of scanned pages are never the property photos we want. Page 1 and page-sized
 * rasters pass here and are additionally checked for content (see
 * isPhotographic).
 */
export function filterImages(
  items: readonly PdfImageInfo[],
  opts: ImageFilterOptions = {},
): PdfImageInfo[] {
  const cfg = { ...DEFAULT_FILTER, ...opts }
  return items.filter((it, index) => {
    if (it.type !== 'image' || isScanForeground(it, items[index + 1])) return false
    // 1-bit rasters are scanned text or line art, never a photo.
    if (it.bpc === 1) return false
    if (it.width < cfg.minWidth || it.height < cfg.minHeight) return false
    const aspect = Math.max(it.width / it.height, it.height / it.width)
    if (aspect > cfg.maxAspectRatio) return false
    const ratio = it.width / it.height
    const longestSide = Math.max(it.width, it.height)
    if (
      longestSide < cfg.squareThreshold &&
      ratio >= cfg.squareAspectMin &&
      ratio <= cfg.squareAspectMax
    ) {
      return false
    }
    return true
  })
}

/** Keep first occurrence, drop later duplicates by hash. */
export function dedupByHash<T extends { hash: string }>(items: readonly T[]): T[] {
  const seen = new Set<string>()
  const out: T[] = []
  for (const it of items) {
    if (seen.has(it.hash)) continue
    seen.add(it.hash)
    out.push(it)
  }
  return out
}

export interface ExtractPhotosOptions {
  destDir: string
  maxPhotos?: number
  /** Country of the listing, for the language of the text page check. */
  country?: string
}

/** From this many text pages that are also half of all judged pictures, the PDF
 *  is a paper file, and its colourless rest is plans and forms. */
const MIN_PAPER_FILE_PAGES = 5
/** Each check is a text recognition of several seconds; appraisals with hundreds
 *  of pictures held an enrich worker for an hour. Pictures beyond this many are
 *  not looked at and not taken. */
const MAX_CHECKED_PICTURES = 100

async function readImageLayout(
  inputPath: string,
  workDir: string,
  imageList: readonly PdfImageInfo[],
): Promise<PdfImagePageLayout[]> {
  const outputPrefix = join(workDir, 'layout')
  try {
    await exec('pdftohtml', ['-xml', '-hidden', '-noroundcoord', '-zoom', String(PDF_LAYOUT_ZOOM), inputPath, outputPrefix], {
      timeout: 30_000,
      maxBuffer: 10 * 1024 * 1024,
    })
    return parseImageLayoutXml(await readFile(`${outputPrefix}.xml`, 'utf8'), imageList)
  } catch {
    return []
  }
}

async function renderImageCluster(
  inputPath: string,
  workDir: string,
  cluster: PdfImageCluster,
  idx: number,
  format: 'jpg' | 'ppm' = 'jpg',
): Promise<Buffer> {
  const outputPrefix = join(workDir, `cluster-${cluster.page}-${cluster.num}-${idx}`)
  const outputPath = `${outputPrefix}.${format}`
  const dpi = cluster.dpi ?? Number(PDF_LAYOUT_RENDER_DPI)
  const scale = dpi / Number(PDF_LAYOUT_RENDER_DPI)
  try {
    await exec(
      'pdftoppm',
      [
        ...(format === 'jpg' ? ['-jpeg', '-jpegopt', 'quality=85'] : []),
        '-r', String(dpi),
        '-f', String(cluster.page), '-l', String(cluster.page),
        '-singlefile',
        '-x', String(Math.floor(cluster.left * scale)),
        '-y', String(Math.floor(cluster.top * scale)),
        '-W', String(Math.round(cluster.width * scale)),
        '-H', String(Math.round(cluster.height * scale)),
        inputPath, outputPrefix,
      ],
      { timeout: 30_000, maxBuffer: 20 * 1024 * 1024 },
    )
    return await readFile(outputPath)
  } catch (err) {
    throw new Error(`PDF image cluster render failed: ${execErrorMessage(err)}`)
  }
}

/** A large raster placed very small would otherwise render a huge page. */
const MAX_TURNED_DPI = 600

const isSameShape = (a: number, b: number) => Math.abs(a / b - 1) < 0.05

/** The crop that shows each turned raster the way its page does, at the raster's
 *  own resolution: the stored raster lies on its side or stands on its head. */
function turnedCrops(
  layout: readonly PdfImagePageLayout[],
  images: readonly PdfImageInfo[],
): Map<string, PdfImageCluster> {
  const placed = new Map(layout.flatMap((page) => page.images)
    .filter((i) => i.num != null)
    .map((i) => [imageKey(i.page, i.num!), i]))
  const crops = new Map<string, PdfImageCluster>()
  for (const { page, num, width, height } of images) {
    const key = imageKey(page, num)
    const at = placed.get(key)
    if (!at) continue
    // Turned and mirrored in one shows with positive extents, only swapped.
    const swapped = isSameShape(at.width / at.height, height / width) && !isSameShape(width / height, 1)
    if (!at.turned && !swapped) continue
    // Any other shape is not this raster's placement.
    if (!swapped && !isSameShape(at.width / at.height, width / height) && !isSameShape(at.width / at.height, height / width)) continue
    const native = Number(PDF_LAYOUT_RENDER_DPI) * Math.max(width, height) / Math.max(at.width, at.height)
    const dpi = Math.round(Math.min(native, MAX_TURNED_DPI))
    const { left, top } = at
    crops.set(key, { page, num, left, top, width: at.width, height: at.height, imageKeys: [key], sliced: false, dpi })
  }
  return crops
}

/** Share of the page from which a raster counts as the page itself. */
const PAGE_SIZED_SHARE = 0.8

function pageSizedKeys(layout: readonly PdfImagePageLayout[]): Set<string> {
  const keys = new Set<string>()
  for (const page of layout) {
    for (const image of page.images) {
      if (image.num == null) continue
      if (image.width * image.height >= page.width * page.height * PAGE_SIZED_SHARE) {
        keys.add(imageKey(image.page, image.num))
      }
    }
  }
  return keys
}

/** Pictures with a soft mask. Without it, as they are extracted, a watermark or
 *  other see-through layer is mostly black. */
function seeThroughKeys(imageList: readonly PdfImageInfo[]): Set<string> {
  return new Set(imageList
    .filter((image, i) => imageList[i + 1]?.type === 'smask' && imageList[i + 1]?.page === image.page)
    .map((image) => imageKey(image.page, image.num)))
}

/** Keys of cover-page, page-sized and see-through candidates and strip stacks
 *  that are a logo, letterhead or text sheet rather than a picture. Judged on
 *  raw pixels. */
async function nonPhotoImages(
  inputPath: string,
  workDir: string,
  imageList: readonly PdfImageInfo[],
  images: readonly PdfImageInfo[],
  clusters: readonly PdfImageCluster[],
  suspects: ReadonlySet<string>,
): Promise<Set<string>> {
  const rejected = new Set<string>()
  const judged = images.filter((i) => i.page === 1 || suspects.has(imageKey(i.page, i.num)))
  await forEachRawImage(inputPath, workDir, imageList, judged, (key, bytes) => {
    if (!bytes || !isPhotographic(bytes)) rejected.add(key)
  })
  for (const [idx, cluster] of clusters.entries()) {
    if (cluster.page !== 1 && !cluster.sliced) continue
    const bytes = await renderImageCluster(inputPath, workDir, cluster, idx, 'ppm').catch(() => null)
    if (!bytes || !isPhotographic(bytes)) rejected.add(imageKey(cluster.page, cluster.num))
  }
  return rejected
}

/** Hands over the raw pixels of each image, which poppler writes without
 *  `-png`, one page at a time to bound the disk space a long scanned appraisal
 *  needs. */
async function forEachRawImage(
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

/**
 * Fetch the PDF at `proxyUrl`, extract embedded raster images, filter and
 * dedupe them, write the keepers to `destDir`. Returns the list of filenames
 * (e.g. `['0.jpg', '1.png']`). Returns `[]` only for a confirmed-empty PDF
 * (fetched fine, no photo-sized image inside). Throws instead of swallowing
 * to `[]` when the fetch or the pdfimages run itself failed — that's a
 * transient problem (network hang, timeout), not evidence the listing has no
 * photos, and the caller (enrich.ts) relies on the distinction to decide
 * between photosCheckedAt (confirmed empty) and photoFailures (retry).
 */
export async function extractPdfPhotos(
  proxyUrl: string,
  opts: ExtractPhotosOptions,
): Promise<string[]> {
  const buf = await fetchPdfBuffer(proxyUrl)
  if (!buf) throw new Error(`failed to fetch PDF for photo extraction: ${proxyUrl}`)

  const workDir = await mkdtemp(join(tmpdir(), 'zvg-pdfimages-'))
  const inputPath = join(workDir, 'in.pdf')

  try {
    await writeFile(inputPath, buf)
    let listOut: string
    try {
      const { stdout } = await exec('pdfimages', ['-list', '-p', inputPath], {
        timeout: 30_000,
        maxBuffer: 10 * 1024 * 1024,
      })
      listOut = stdout
    } catch (err) {
      throw new Error(`pdfimages -list failed: ${execErrorMessage(err)}`)
    }
    const imageList = parseImageList(listOut)
    const wanted = filterImages(imageList)
    // Without a candidate there may still be a picture stored as strips.
    if (wanted.length === 0 && imageList.length < 3) return []

    const wantedKeys = new Set(wanted.map((info) => imageKey(info.page, info.num)))
    const layout = await readImageLayout(inputPath, workDir, imageList)
    const clusters = findFragmentedImageClusters(layout, wantedKeys)
    const clusteredKeys = new Set(clusters.flatMap((cluster) => cluster.imageKeys))
    const individualWanted = wanted.filter((info) => !clusteredKeys.has(imageKey(info.page, info.num)))

    // `-j -png`: emit JPEG-encoded images as .jpg, everything else as .png.
    // This avoids browser-hostile JP2/PPM/TIFF outputs that `-all` would write.
    const prefix = join(workDir, 'img')
    if (individualWanted.length > 0) {
      try {
        await exec('pdfimages', ['-j', '-png', '-p', inputPath, prefix], {
          timeout: 120_000,
          maxBuffer: 50 * 1024 * 1024,
        })
      } catch (err) {
        // One corrupt stream makes pdfimages exit non-zero after it has written
        // the other images: keep those.
        const extracted = (await readdir(workDir)).some((f) => f.startsWith('img-'))
        if (!extracted) throw new Error(`pdfimages extraction failed: ${execErrorMessage(err)}`)
        console.warn(`[extract/pdf-images] partial extraction of ${proxyUrl}: ${execErrorMessage(err).slice(0, 200)}`)
      }
    }
    const rejects = await nonPhotoImages(
      inputPath, workDir, imageList, individualWanted, clusters,
      new Set([...pageSizedKeys(layout), ...seeThroughKeys(imageList)]),
    )

    const files = await readdir(workDir)
    const fileByPageNum = new Map<string, string>()
    for (const f of files) {
      const m = /^img-(\d+)-(\d+)\.([a-z0-9]+)$/i.exec(f)
      if (!m) continue
      fileByPageNum.set(`${Number(m[1])}:${Number(m[2])}`, f)
    }

    const turned = turnedCrops(layout, individualWanted)
    // Landscape first: camera-shot property photos are almost always
    // landscape, while portrait images in Gutachten are usually data sheets,
    // floor plans, or geoport maps. This puts the most photo-like image at
    // index 0, which becomes the listing's thumbnail.
    const sorted = [
      ...clusters.filter((c) => !rejects.has(imageKey(c.page, c.num))).map((cluster) => ({
        kind: 'cluster' as const,
        cluster,
        page: cluster.page,
        num: cluster.num,
        width: cluster.width,
        height: cluster.height,
      })),
      ...individualWanted.filter((i) => !rejects.has(imageKey(i.page, i.num))).map((info) => {
        const crop = turned.get(imageKey(info.page, info.num))
        const { page, num } = info
        const { width, height } = crop ?? info
        return { kind: 'image' as const, crop, page, num, width, height }
      }),
    ].sort((a, b) => {
      const aLandscape = a.width >= a.height ? 0 : 1
      const bLandscape = b.width >= b.height ? 0 : 1
      if (aLandscape !== bLandscape) return aLandscape - bLandscape
      return a.page - b.page || a.num - b.num
    })
    const maxPhotos = opts.maxPhotos ?? Number.POSITIVE_INFINITY
    const languages = ocrLanguages(opts.country)
    const withBytes: { file: string; bytes: Buffer; hash: string; page: number; num: number; cluster?: PdfImageCluster }[] = []
    // By hash: a page repeated within the PDF counts once.
    const checked = new Set<string>()
    const judged = new Set<string>()
    const textPages = new Set<string>()
    const seenHashes = new Set<string>()
    let clusterIndex = 0
    // Renders of one raster differ by rounding, so repeats are told by it.
    const turnedRasters = new Set<string>()
    for (const entry of sorted) {
      // Stop reading/rendering once enough distinct photos are buffered, or
      // enough pictures have been looked at.
      if (seenHashes.size >= maxPhotos || checked.size >= MAX_CHECKED_PICTURES) break
      let file = `cluster-${entry.page}-${entry.num}.jpg`
      let bytes: Buffer
      let rendered = entry.kind === 'cluster' ? entry.cluster : undefined
      if (entry.kind === 'cluster') {
        bytes = await renderImageCluster(inputPath, workDir, entry.cluster, clusterIndex++)
      } else {
        const extracted = fileByPageNum.get(`${entry.page}:${entry.num}`)
        if (!extracted) continue
        file = extracted
        bytes = await readFile(join(workDir, file))
        if (entry.crop) {
          const stored = imageContentHash(bytes)
          if (turnedRasters.has(stored)) continue
          turnedRasters.add(stored)
          // A picture that cannot be rendered is kept as stored.
          const upright = await renderImageCluster(inputPath, workDir, entry.crop, clusterIndex++)
            .catch((err) => { console.warn(`[extract/pdf-images] ${execErrorMessage(err).slice(0, 200)}`) })
          if (upright) {
            bytes = upright
            file = `cluster-${entry.page}-${entry.num}.jpg`
            rendered = entry.crop
          }
        }
      }
      const hash = imageContentHash(bytes)
      // Rendered clusters lie in the work dir under another name.
      const path = join(workDir, file)
      if (rendered) await writeFile(path, bytes)
      // A repeat adds nothing, and one whose recognition failed would run it again.
      if (checked.has(hash)) continue
      checked.add(hash)
      const words = await countImageWords(path, languages, hash)
      if (words != null) judged.add(hash)
      if (words != null && words >= TEXT_PAGE_WORDS) {
        textPages.add(hash)
        continue
      }
      seenHashes.add(hash)
      withBytes.push({
        file, bytes, hash,
        page: entry.page,
        num: entry.num,
        cluster: rendered,
      })
    }
    if (checked.size >= MAX_CHECKED_PICTURES && seenHashes.size < maxPhotos) {
      console.warn(`[extract/pdf-images] stopped after ${MAX_CHECKED_PICTURES} of ${sorted.length} pictures: ${proxyUrl}`)
    }
    const grey = new Set<string>()
    if (textPages.size >= MIN_PAPER_FILE_PAGES && textPages.size * 2 >= judged.size) {
      const mark = (key: string, pixels: Buffer | null) => {
        if (pixels && isNearGrey(pixels)) grey.add(key)
      }
      // A page that cannot be read again keeps its pictures, not the whole PDF
      // from delivering any.
      const single = withBytes.filter((e) => !e.cluster)
      for (const page of new Set(single.map((e) => e.page))) {
        await forEachRawImage(inputPath, workDir, imageList, single.filter((e) => e.page === page), mark)
          .catch((err) => console.warn(`[extract/pdf-images] ${execErrorMessage(err).slice(0, 200)}`))
      }
      for (const [idx, { cluster, page, num }] of withBytes.entries()) {
        if (cluster) mark(imageKey(page, num), await renderImageCluster(inputPath, workDir, cluster, idx, 'ppm').catch(() => null))
      }
    }
    const deduped = dedupByHash(withBytes.filter((e) => !grey.has(imageKey(e.page, e.num)))).slice(0, maxPhotos)
    if (deduped.length === 0) return []

    await mkdir(opts.destDir, { recursive: true })
    const written: string[] = []
    // Content-addressable filename: `<hash-prefix>.<ext>`. A unique byte stream
    // gets a unique URL, so the API can serve files with `immutable` honestly
    // — re-extracting the same image just produces the same filename.
    for (const entry of deduped) {
      const ext = (extname(entry.file).toLowerCase() || '.jpg').replace(/^\./, '')
      const name = `${entry.hash.slice(0, 16)}.${ext}`
      await writeFile(join(opts.destDir, name), entry.bytes)
      written.push(name)
    }
    return written
  } finally {
    await rm(workDir, { recursive: true, force: true })
  }
}
