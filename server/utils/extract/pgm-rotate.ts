// Rotation of binary PGM (P5, 8-bit) bitmaps. `pdftoppm -gray` writes exactly
// this format, so a scanned page can be turned upright for OCR without an image
// library or ImageMagick in the app image.

export interface Pgm {
  width: number
  height: number
  /** Row-major 8-bit gray pixels, width * height bytes. */
  pixels: Buffer
}

/** Parses a P5 PGM with maxval ≤ 255; null for anything else. */
export function parsePgm(file: Buffer): Pgm | null {
  let pos = 0
  const token = (): string | null => {
    // Skip whitespace and `#` comments, then read up to the next whitespace.
    for (;;) {
      while (pos < file.length && /\s/.test(String.fromCharCode(file[pos]!))) pos++
      if (file[pos] !== 0x23) break
      while (pos < file.length && file[pos] !== 0x0a) pos++
    }
    const start = pos
    while (pos < file.length && !/\s/.test(String.fromCharCode(file[pos]!))) pos++
    return pos > start ? file.toString('latin1', start, pos) : null
  }
  if (token() !== 'P5') return null
  const width = Number(token())
  const height = Number(token())
  const maxval = Number(token())
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) return null
  if (!Number.isInteger(maxval) || maxval < 1 || maxval > 255) return null
  pos += 1 // exactly one whitespace byte separates the header from the pixels
  const pixels = file.subarray(pos, pos + width * height)
  return pixels.length === width * height ? { width, height, pixels } : null
}

export function encodePgm({ width, height, pixels }: Pgm): Buffer {
  return Buffer.concat([Buffer.from(`P5\n${width} ${height}\n255\n`, 'latin1'), pixels])
}

/** Rotates clockwise by 90, 180 or 270 degrees (0 returns the input). */
export function rotatePgm(image: Pgm, degrees: 0 | 90 | 180 | 270): Pgm {
  const { width, height, pixels } = image
  if (degrees === 0) return image
  const out = Buffer.allocUnsafe(pixels.length)
  if (degrees === 180) {
    for (let i = 0; i < pixels.length; i++) out[pixels.length - 1 - i] = pixels[i]!
    return { width, height, pixels: out }
  }
  // 90° / 270° swap the axes: the result is height wide and width high.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const value = pixels[y * width + x]!
      if (degrees === 90) out[x * height + (height - 1 - y)] = value
      else out[(width - 1 - x) * height + y] = value
    }
  }
  return { width: height, height: width, pixels: out }
}
