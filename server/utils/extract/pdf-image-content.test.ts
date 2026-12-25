import { describe, expect, it } from 'vitest'
import { isPhotographic } from './pdf-image-content'

/** A 10x10 PPM whose first `share` of pixels have `value`, the rest mid-grey. */
function ppm(value: number, share: number): Buffer {
  const pixels = Buffer.alloc(300, 120)
  pixels.fill(value, 0, Math.round(share * 100) * 3)
  return Buffer.concat([Buffer.from('P6\n10 10\n255\n'), pixels])
}

describe('isPhotographic', () => {
  it('accepts a picture with some bright sky', () => {
    expect(isPhotographic(ppm(250, 0.3))).toBe(true)
  })

  it('rejects logos, letterheads and blank sheets', () => {
    expect(isPhotographic(ppm(255, 0.8))).toBe(false)
  })

  it('rejects a mostly black raster (a logo whose transparency was dropped)', () => {
    expect(isPhotographic(ppm(0, 0.7))).toBe(false)
  })

  it('rejects bilevel rasters', () => {
    expect(isPhotographic(Buffer.from('P4\n8 1\n\xff', 'latin1'))).toBe(false)
  })
})
