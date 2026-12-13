import { describe, expect, it } from 'vitest'
import { encodePgm, parsePgm, rotatePgm } from './pgm-rotate'

// 3 wide, 2 high:  1 2 3
//                  4 5 6
const image = { width: 3, height: 2, pixels: Buffer.from([1, 2, 3, 4, 5, 6]) }

describe('rotatePgm', () => {
  it('rotates clockwise by 90°', () => {
    // 4 1
    // 5 2
    // 6 3
    expect(rotatePgm(image, 90)).toEqual({ width: 2, height: 3, pixels: Buffer.from([4, 1, 5, 2, 6, 3]) })
  })

  it('rotates by 180°', () => {
    expect(rotatePgm(image, 180)).toEqual({ width: 3, height: 2, pixels: Buffer.from([6, 5, 4, 3, 2, 1]) })
  })

  it('rotates clockwise by 270°', () => {
    // 3 6
    // 2 5
    // 1 4
    expect(rotatePgm(image, 270)).toEqual({ width: 2, height: 3, pixels: Buffer.from([3, 6, 2, 5, 1, 4]) })
  })

  it('returns the image unchanged for 0° and is undone by the complementary turn', () => {
    expect(rotatePgm(image, 0)).toBe(image)
    expect(rotatePgm(rotatePgm(image, 90), 270)).toEqual(image)
  })
})

describe('parsePgm / encodePgm', () => {
  it('round-trips and skips header comments', () => {
    expect(parsePgm(encodePgm(image))).toEqual(image)
    const commented = Buffer.concat([Buffer.from('P5\n# made by pdftoppm\n3 2\n255\n'), image.pixels])
    expect(parsePgm(commented)).toEqual(image)
  })

  it('rejects other formats and truncated data', () => {
    expect(parsePgm(Buffer.from('P6\n1 1\n255\nabc'))).toBeNull()
    expect(parsePgm(Buffer.from('P5\n3 2\n255\n\x01\x02'))).toBeNull()
    expect(parsePgm(Buffer.from('P5\n3 2\n65535\n'))).toBeNull()
  })
})
