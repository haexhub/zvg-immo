// Tells pictures from the other rasters PDFs carry: scan layers, logos,
// letterheads and blank sheets.

import type { PdfImageInfo } from './pdf-image-layout'

/** Scanners split a page into a low-resolution colour layer and a sharper
 *  bilevel mask (MRC), attached as a soft or a stencil mask. On its own that
 *  layer is a dark smear, not a picture. */
export function isScanForeground(image: PdfImageInfo, next: PdfImageInfo | undefined): boolean {
  return (
    (next?.type === 'smask' || next?.type === 'mask') &&
    next.page === image.page &&
    /^(?:ccitt|jbig2)$/.test(next.enc) &&
    next.width >= image.width * 1.5
  )
}

const MAX_WHITE_SHARE = 0.45
const MAX_BLACK_SHARE = 0.5
const SAMPLES = 20_000

/**
 * Whether a binary PPM raster looks like a photo, aerial view or coloured map:
 * logos, letterheads and text sheets are mostly white or (with a dropped alpha
 * channel) mostly black. Grey and bilevel rasters are PGM/PBM and count as not
 * photographic unless grey tones carry them.
 */
export function isPhotographic(pnm: Buffer): boolean {
  const shares = lightAndDarkShares(pnm)
  return shares != null && shares.white <= MAX_WHITE_SHARE && shares.black <= MAX_BLACK_SHARE
}

/** Also tells a mostly transparent soft mask, whose clear pixels are black. */
export function isMostlyBlack(pnm: Buffer): boolean {
  return (lightAndDarkShares(pnm)?.black ?? 0) > MAX_BLACK_SHARE
}

function lightAndDarkShares(pnm: Buffer): { white: number; black: number } | null {
  const header = /^P([56])\s+(\d+)\s+(\d+)\s+255\s/.exec(pnm.subarray(0, 64).toString('latin1'))
  if (!header) return null
  const channels = header[1] === '6' ? 3 : 1
  const pixels = Number(header[2]) * Number(header[3])
  const step = Math.max(1, Math.floor(pixels / SAMPLES))
  let total = 0
  let white = 0
  let black = 0
  for (let p = 0; p < pixels; p += step) {
    const at = header[0].length + p * channels
    if (at + channels > pnm.length) break
    const px = pnm.subarray(at, at + channels)
    total++
    if (px.every((v) => v >= 235)) white++
    if (px.every((v) => v <= 25)) black++
  }
  return total > 0 ? { white: white / total, black: black / total } : null
}
