import { describe, expect, it } from 'vitest'
import { findPictureRegions } from './page-picture'
import type { Pgm } from './pgm-rotate'

function sheet(paper = 250): Pgm {
  return { width: 560, height: 800, pixels: Buffer.alloc(560 * 800, paper) }
}

function paint(page: Pgm, [left, top, right, bottom]: [number, number, number, number], tone: (x: number, y: number) => number) {
  for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) page.pixels[y * page.width + x] = tone(x, y)
}

const gradient = (x: number, y: number) => 40 + ((x + y) % 140)

describe('findPictureRegions', () => {
  it('finds a photo printed on a sheet, also on off-white paper', () => {
    for (const paper of [250, 215]) {
      const page = sheet(paper)
      paint(page, [100, 200, 400, 400], gradient)
      expect(findPictureRegions(page)).toEqual([{ left: 100, top: 200, width: 300, height: 200 }])
    }
  })

  it('returns separate photos, the largest first', () => {
    const page = sheet()
    paint(page, [50, 100, 200, 200], gradient)
    paint(page, [50, 300, 450, 600], gradient)
    expect(findPictureRegions(page).map((r) => r.top)).toEqual([300, 100])
  })

  it('ignores text, logos, shaded boxes and long strips', () => {
    const page = sheet()
    // Text lines: a third of each line's height is ink.
    paint(page, [50, 40, 500, 200], (x, y) => (y % 12 < 4 && x % 5 < 3 ? 20 : 250))
    paint(page, [500, 20, 550, 70], gradient)
    paint(page, [50, 250, 500, 400], (x, y) => (y % 12 < 4 && x % 6 < 2 ? 20 : 205))
    paint(page, [0, 500, 560, 580], gradient)
    expect(findPictureRegions(page)).toEqual([])
  })

  it('finds nothing on an empty sheet', () => {
    expect(findPictureRegions(sheet())).toEqual([])
  })
})
