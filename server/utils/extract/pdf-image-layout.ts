// Parses `pdfimages -list` and `pdftohtml -xml` output and finds pictures a PDF
// stores as several adjacent raster tiles.

import { maxOf, minOf } from '~/lib/array-math'

const CLUSTER_CROP_PADDING = 2
const FRAGMENTED_CLUSTER = {
  minImages: 3,
  minWidth: 300,
  minHeight: 250,
  maxGap: 3,
} as const

export interface PdfImageInfo {
  page: number
  num: number
  type: string
  width: number
  height: number
  color: string
  bpc: number
  enc: string
}

export interface PdfImagePlacement {
  page: number
  num: number | null
  left: number
  top: number
  width: number
  height: number
  /** The page shows the raster turned or mirrored. */
  turned?: boolean
}

export interface PdfImagePageLayout {
  page: number
  width: number
  height: number
  images: PdfImagePlacement[]
}

export interface PdfImageCluster {
  page: number
  num: number
  left: number
  top: number
  width: number
  height: number
  imageKeys: string[]
  /** Kept only because it is a stack of strips, so its content is unverified. */
  sliced: boolean
  /** Render resolution, where it differs from the layout's. */
  dpi?: number
}

/**
 * Parse `pdfimages -list -p` output (whitespace-separated columns; one header
 * line, one rule line, then one row per image).
 */
export function parseImageList(stdout: string): PdfImageInfo[] {
  const out: PdfImageInfo[] = []
  for (const raw of stdout.split('\n')) {
    const line = raw.trim()
    if (!line || line.startsWith('page') || line.startsWith('---')) continue
    const cols = line.split(/\s+/)
    if (cols.length < 9) continue
    const page = Number(cols[0])
    const num = Number(cols[1])
    const width = Number(cols[3])
    const height = Number(cols[4])
    if (![page, num, width, height].every(Number.isFinite)) continue
    out.push({
      page,
      num,
      type: cols[2] ?? 'image',
      width,
      height,
      color: cols[5] ?? '',
      bpc: Number(cols[7]),
      enc: cols[8] ?? '',
    })
  }
  return out
}

function parseXmlAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  for (const match of raw.matchAll(/\b([a-zA-Z_][\w:-]*)="([^"]*)"/g)) {
    attrs[match[1]!] = match[2]!
  }
  return attrs
}

function finiteNumber(raw: string | undefined): number | null {
  if (raw == null || raw.trim() === '') return null
  const n = Number(raw)
  return Number.isFinite(n) ? n : null
}

/**
 * Parse `pdftohtml -xml` image placements. Poppler's XML uses page-local
 * coordinates at the configured zoom; with `-zoom 1.5` those coordinates map
 * to `pdftoppm -r 108` crop pixels.
 */
export function parseImageLayoutXml(xml: string, imageList: readonly PdfImageInfo[] = []): PdfImagePageLayout[] {
  const imageNumsByPage = new Map<number, number[]>()
  for (const info of imageList) {
    // pdftohtml places stencils too; masks have no placement of their own.
    if (info.type !== 'image' && info.type !== 'stencil') continue
    const nums = imageNumsByPage.get(info.page) ?? []
    nums.push(info.num)
    imageNumsByPage.set(info.page, nums)
  }

  const pages: PdfImagePageLayout[] = []
  for (const pageMatch of xml.matchAll(/<page\b([^>]*)>([\s\S]*?)<\/page>/g)) {
    const attrs = parseXmlAttrs(pageMatch[1]!)
    const page = finiteNumber(attrs.number)
    const width = finiteNumber(attrs.width)
    const height = finiteNumber(attrs.height)
    if (page == null || width == null || height == null) continue

    const nums = imageNumsByPage.get(page) ?? []
    const images: PdfImagePlacement[] = []
    let imageIndex = 0
    for (const imageMatch of pageMatch[2]!.matchAll(/<image\b([^>]*)\/>/g)) {
      const imageAttrs = parseXmlAttrs(imageMatch[1]!)
      const left = finiteNumber(imageAttrs.left)
      const top = finiteNumber(imageAttrs.top)
      const imageWidth = finiteNumber(imageAttrs.width)
      const imageHeight = finiteNumber(imageAttrs.height)
      if (left == null || top == null || imageWidth == null || imageHeight == null) continue
      // Poppler gives a raster that is turned or mirrored a negative extent.
      const turned = imageWidth < 0 || imageHeight < 0
      images.push({
        page,
        num: nums[imageIndex] ?? null,
        left: Math.min(left, left + imageWidth),
        top: Math.min(top, top + imageHeight),
        width: Math.abs(imageWidth),
        height: Math.abs(imageHeight),
        ...(turned ? { turned } : {}),
      })
      imageIndex += 1
    }
    pages.push({ page, width, height, images })
  }
  return pages
}

export function imageKey(page: number, num: number): string {
  return `${page}:${num}`
}

/** Full-width strips of one picture, as some scanners and PDF printers write
 *  them. Strips covering the whole page are a scanned sheet, not a photo. */
function isSlicedPicture(group: readonly PdfImagePlacement[], page: PdfImagePageLayout): boolean {
  const widths = group.map((img) => img.width)
  if (maxOf(widths) - minOf(widths) > FRAGMENTED_CLUSTER.maxGap) return false
  const lefts = group.map((img) => img.left)
  if (maxOf(lefts) - minOf(lefts) > FRAGMENTED_CLUSTER.maxGap) return false
  const height = maxOf(group.map((img) => img.top + img.height)) - minOf(group.map((img) => img.top))
  return !(maxOf(widths) >= page.width * 0.85 && height >= page.height * 0.85)
}

function touches(a: PdfImagePlacement, b: PdfImagePlacement, maxGap: number): boolean {
  const aRight = a.left + a.width
  const bRight = b.left + b.width
  const aBottom = a.top + a.height
  const bBottom = b.top + b.height
  return (
    a.left <= bRight + maxGap &&
    b.left <= aRight + maxGap &&
    a.top <= bBottom + maxGap &&
    b.top <= aBottom + maxGap
  )
}

/**
 * Detect visually contiguous image tiles. Some PDFs, especially Microsoft
 * Print-to-PDF appraisal documents, store one displayed map, plan or photo as
 * multiple adjacent raster XObjects; extracting those objects directly produces
 * broken gallery images. A cluster is only emitted when it contains at least
 * one image that the normal gallery-image filter would otherwise keep.
 */
export function findFragmentedImageClusters(
  pages: readonly PdfImagePageLayout[],
  wantedKeys: ReadonlySet<string>,
): PdfImageCluster[] {
  const clusters: PdfImageCluster[] = []
  for (const page of pages) {
    if (page.images.length < FRAGMENTED_CLUSTER.minImages) continue

    const seen = new Set<number>()
    for (let i = 0; i < page.images.length; i += 1) {
      if (seen.has(i)) continue
      const group: PdfImagePlacement[] = []
      const queue = [i]
      seen.add(i)
      while (queue.length > 0) {
        const idx = queue.shift()!
        const current = page.images[idx]!
        group.push(current)
        for (let j = 0; j < page.images.length; j += 1) {
          if (seen.has(j)) continue
          if (!touches(current, page.images[j]!, FRAGMENTED_CLUSTER.maxGap)) continue
          seen.add(j)
          queue.push(j)
        }
      }

      if (group.length < FRAGMENTED_CLUSTER.minImages) continue
      const nums = group
        .map((img) => img.num)
        .filter((num): num is number => num != null)
        .sort((a, b) => a - b)
      const keys = nums.map((num) => imageKey(page.page, num))
      // Slices of one picture are each too small to be wanted on their own.
      const sliced = !keys.some((key) => wantedKeys.has(key))
      if (sliced && !isSlicedPicture(group, page)) continue

      const left = Math.max(0, minOf(group.map((img) => img.left)) - CLUSTER_CROP_PADDING)
      const top = Math.max(0, minOf(group.map((img) => img.top)) - CLUSTER_CROP_PADDING)
      const right = Math.min(page.width, maxOf(group.map((img) => img.left + img.width)) + CLUSTER_CROP_PADDING)
      const bottom = Math.min(page.height, maxOf(group.map((img) => img.top + img.height)) + CLUSTER_CROP_PADDING)
      const width = right - left
      const height = bottom - top
      if (width < FRAGMENTED_CLUSTER.minWidth || height < FRAGMENTED_CLUSTER.minHeight) continue
      if (nums.length === 0) continue
      clusters.push({
        page: page.page,
        num: minOf(nums),
        left,
        top,
        width,
        height,
        imageKeys: keys,
        sliced,
      })
    }
  }
  return clusters
}
