import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { imageSize } from './image-bytes'

vi.mock('./pdf-text', () => ({ fetchPdfBuffer: vi.fn() }))

// tesseract is only in the app image.
vi.mock('./pdf-photo-text', async (original) => ({
  ...(await original<typeof import('./pdf-photo-text')>()),
  countImageWords: vi.fn(async () => null),
}))

const { countImageWords } = await import('./pdf-photo-text')
const { fetchPdfBuffer } = await import('./pdf-text')
const { extractPdfPagePhotos } = await import('./pdf-page-photos')

/** One A4 page per raster, each filled by a 280x400 grey scan. */
function scannedPdf(tones: ((x: number, y: number) => number)[]): Buffer {
  const objects: Buffer[] = []
  const add = (body: string | Buffer) => objects.push(Buffer.from(body as string))
  const stream = (dict: string, data: Buffer) =>
    Buffer.concat([Buffer.from(`<<${dict}/Length ${data.length}>>stream\n`), data, Buffer.from('\nendstream')])
  add('<</Type/Catalog/Pages 2 0 R>>')
  add(`<</Type/Pages/Count ${tones.length}/Kids[${tones.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`)
  tones.forEach((tone, i) => {
    const first = 3 + i * 3
    const scan = Buffer.alloc(280 * 400)
    for (let y = 0; y < 400; y++) for (let x = 0; x < 280; x++) scan[y * 280 + x] = tone(x, y)
    add(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 560 800]/Contents ${first + 1} 0 R/Resources<</XObject<</I ${first + 2} 0 R>>>>>>`)
    objects.push(stream('', Buffer.from('q 560 0 0 800 0 0 cm /I Do Q')))
    objects.push(stream('/Type/XObject/Subtype/Image/Width 280/Height 400/ColorSpace/DeviceGray/BitsPerComponent 8', scan))
  })
  return Buffer.concat([
    Buffer.from('%PDF-1.4\n'),
    ...objects.flatMap((body, i) => [Buffer.from(`${i + 1} 0 obj\n`), body, Buffer.from('\nendobj\n')]),
    Buffer.from(`trailer<</Size ${objects.length + 1}/Root 1 0 R>>\n%%EOF`),
  ])
}

const blank = () => 250
const withPhoto = (x: number, y: number) =>
  x >= 50 && x < 200 && y >= 100 && y < 200 ? 40 + ((x * 2 + y * 2) % 140) : 250

describe('extractPdfPagePhotos', () => {
  let destDir: string

  beforeEach(async () => {
    destDir = await mkdtemp(join(tmpdir(), 'pdf-page-photos-test-'))
  })

  afterEach(async () => {
    await rm(destDir, { recursive: true, force: true })
  })

  it('drops a crop that is full of words', async () => {
    vi.mocked(fetchPdfBuffer).mockResolvedValue(scannedPdf([withPhoto]))
    vi.mocked(countImageWords).mockResolvedValueOnce(80)

    expect(await extractPdfPagePhotos('https://example.test/scan.pdf', { destDir })).toEqual([])
  })

  it('crops the photo out of a scanned page', async () => {
    vi.mocked(fetchPdfBuffer).mockResolvedValue(scannedPdf([blank, withPhoto]))

    const files = await extractPdfPagePhotos('https://example.test/scan.pdf', { destDir })

    expect(files).toHaveLength(1)
    expect(await readdir(destDir)).toEqual(files)
    // 300x200 of the 800 px search page, cropped at 2.5 times that size.
    expect(imageSize(await readFile(join(destDir, files[0]!)))).toEqual({ width: 750, height: 500 })
  })

  it('confirms a scan without photos and a file poppler cannot read as empty', async () => {
    vi.mocked(fetchPdfBuffer).mockResolvedValueOnce(scannedPdf([blank]))
    expect(await extractPdfPagePhotos('https://example.test/scan.pdf', { destDir })).toEqual([])
    vi.mocked(fetchPdfBuffer).mockResolvedValueOnce(Buffer.from('%PDF-1.4\nbroken'))
    expect(await extractPdfPagePhotos('https://example.test/scan.pdf', { destDir })).toEqual([])
  })

  it('throws when the document cannot be fetched, so the run tries again', async () => {
    vi.mocked(fetchPdfBuffer).mockResolvedValue(null)
    await expect(extractPdfPagePhotos('https://example.test/scan.pdf', { destDir })).rejects.toThrow('failed to fetch')
  })
})
