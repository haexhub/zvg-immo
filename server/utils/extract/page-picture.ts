// Finds a photo on a rendered page. Scanned brochures hold the whole sheet as
// one raster, so the photo printed on it is no image object of its own.

import type { Pgm } from './pgm-rotate'

export interface PageRegion {
  left: number
  top: number
  width: number
  height: number
}

/** Blocks along the page's longer side. */
const GRID = 80
/** A pixel counts as paper from this share of the paper's own brightness on. */
const PAPER_SHARE = 0.9
/** Print leaves most of a block as paper, a picture covers it. */
const MAX_PAPER_SHARE = 0.25
const MIN_WIDTH_SHARE = 0.18
const MIN_HEIGHT_SHARE = 0.08
const MIN_FILL = 0.6
/** Shaded table rows and stamps are flat; pictures vary from block to block. */
const MIN_TONE_DEVIATION = 14
const MAX_ASPECT_RATIO = 4
/** Shaded text boxes and bar charts sit mostly on one tone, unlike a photo. */
const TONE_WINDOW = 13
const MAX_SINGLE_TONE_SHARE = 0.5

/** Brightness of the paper: the most common light tone (scans are off-white). */
function paperTone(pixels: Uint8Array): number {
  const histogram = new Array<number>(256).fill(0)
  for (const value of pixels) histogram[value]!++
  let tone = 255
  for (let value = 255; value >= 160; value--) if (histogram[value]! > histogram[tone]!) tone = value
  return tone
}

function deviation(values: readonly number[]): number {
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length
  return Math.sqrt(values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length)
}

/** Largest share of the region's pixels that lies within one narrow tone range. */
function singleToneShare(page: Pgm, region: PageRegion): number {
  const histogram = new Array<number>(256).fill(0)
  for (let y = region.top; y < region.top + region.height; y++) {
    const start = y * page.width + region.left
    for (const value of page.pixels.subarray(start, start + region.width)) histogram[value]!++
  }
  let inWindow = 0
  let most = 0
  for (let value = 0; value < 256; value++) {
    inWindow += histogram[value]! - (histogram[value - TONE_WINDOW] ?? 0)
    most = Math.max(most, inWindow)
  }
  return most / (region.width * region.height)
}

/** Areas of a rendered grey page that look like a printed photo, largest first. */
export function findPictureRegions(page: Pgm): PageRegion[] {
  const { width, height, pixels } = page
  const size = Math.max(4, Math.round(Math.max(width, height) / GRID))
  const columns = Math.floor(width / size)
  const rows = Math.floor(height / size)
  const paper = paperTone(pixels) * PAPER_SHARE
  const tones = new Float64Array(columns * rows)
  const covered = new Uint8Array(columns * rows)
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      let sum = 0
      let light = 0
      for (let y = row * size; y < (row + 1) * size; y++) {
        for (let x = column * size; x < (column + 1) * size; x++) {
          const value = pixels[y * width + x]!
          sum += value
          if (value >= paper) light++
        }
      }
      const block = row * columns + column
      tones[block] = sum / (size * size)
      covered[block] = light / (size * size) <= MAX_PAPER_SHARE ? 1 : 0
    }
  }

  const regions: PageRegion[] = []
  for (let start = 0; start < covered.length; start++) {
    if (!covered[start]) continue
    covered[start] = 0
    const blocks = [start]
    let [left, right, top, bottom] = [columns, 0, rows, 0]
    for (let i = 0; i < blocks.length; i++) {
      const block = blocks[i]!
      const column = block % columns
      const row = Math.floor(block / columns)
      left = Math.min(left, column)
      right = Math.max(right, column)
      top = Math.min(top, row)
      bottom = Math.max(bottom, row)
      const neighbours = [
        column > 0 ? block - 1 : -1,
        column < columns - 1 ? block + 1 : -1,
        block - columns,
        block + columns,
      ]
      for (const next of neighbours) {
        if (next < 0 || next >= covered.length || !covered[next]) continue
        covered[next] = 0
        blocks.push(next)
      }
    }
    const across = right - left + 1
    const down = bottom - top + 1
    if (across < columns * MIN_WIDTH_SHARE || down < rows * MIN_HEIGHT_SHARE) continue
    if (Math.max(across / down, down / across) > MAX_ASPECT_RATIO) continue
    if (blocks.length < across * down * MIN_FILL) continue
    if (deviation(blocks.map((block) => tones[block]!)) < MIN_TONE_DEVIATION) continue
    const region = { left: left * size, top: top * size, width: across * size, height: down * size }
    if (singleToneShare(page, region) <= MAX_SINGLE_TONE_SHARE) regions.push(region)
  }
  return regions.sort((a, b) => b.width * b.height - a.width * a.height)
}
