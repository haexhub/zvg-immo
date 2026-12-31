import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { extractPdfPhotos } from './pdf-images'
import { countImageWords } from './pdf-photo-text'
import { fetchPdfBuffer } from './pdf-text'

vi.mock('./pdf-text', () => ({ fetchPdfBuffer: vi.fn() }))
// tesseract is only in the app image.
vi.mock('./pdf-photo-text', async (original) => ({
  ...(await original<typeof import('./pdf-photo-text')>()),
  countImageWords: vi.fn(async () => null),
}))

interface Picture { width: number; height: number; sheet: boolean; box: [number, number, number, number]; colour?: boolean; matrix?: string
  /** A soft mask: `clear` also blacks out what it hides, like a watermark. */
  mask?: 'clear' | 'opaque' }

/** A "sheet" is white with a few dark lines like a text page; the rest is a
 *  mid-tone gradient like a photo. `seed` keeps the rasters distinct. */
function pixels({ width, height, sheet, colour }: Picture, seed: number): Buffer {
  const out = Buffer.alloc(width * height * 3)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = sheet ? (y % 40 < 4 && x > seed ? 40 : 250) : 60 + ((x + y + seed * 7) % 120)
      const at = (y * width + x) * 3
      out.fill(v, at, at + 3)
      if (colour) out[at + 2] = v >> 2
    }
  }
  return out
}

const PASSWORD_PAD = Buffer.from('28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a', 'hex')
const md5 = (...parts: Buffer[]) => createHash('md5').update(Buffer.concat(parts)).digest()

/** RC4, written out because current OpenSSL no longer offers it. */
function rc4(key: Buffer, data: Buffer): Buffer {
  const s = Array.from({ length: 256 }, (_, i) => i)
  for (let i = 0, j = 0; i < 256; i++) {
    j = (j + s[i]! + key[i % key.length]!) & 255
    ;[s[i], s[j]] = [s[j]!, s[i]!]
  }
  const out = Buffer.from(data)
  for (let n = 0, i = 0, j = 0; n < out.length; n++) {
    i = (i + 1) & 255
    j = (j + s[i]!) & 255
    ;[s[i], s[j]] = [s[j]!, s[i]!]
    out[n]! ^= s[(s[i]! + s[j]!) & 255]!
  }
  return out
}

/** The standard handler's oldest form, with an empty password: opens for
 *  anyone, but forbids copying. */
function noCopyEncryption() {
  const owner = Buffer.alloc(32, 1)
  const permissions = Buffer.alloc(4)
  permissions.writeInt32LE(-60)
  const fileId = Buffer.alloc(16, 2)
  const key = md5(PASSWORD_PAD, owner, permissions, fileId).subarray(0, 5)
  return {
    stream: (object: number, data: Buffer) =>
      rc4(md5(key, Buffer.from([object & 255, object >> 8, 0, 0, 0])).subarray(0, 10), data),
    dictionary: `<< /Filter /Standard /V 1 /R 2 /P -60 /O <${owner.toString('hex')}> /U <${rc4(key, PASSWORD_PAD).toString('hex')}> >>`,
    fileId: `[<${fileId.toString('hex')}> <${fileId.toString('hex')}>]`,
  }
}

/** A PDF with one 600 x 800 pt page per entry, each placing its pictures. */
function pdfWith(pages: Picture[][], cropBox?: string, noCopy = false): Buffer {
  const encryption = noCopy ? noCopyEncryption() : undefined
  const objects: Buffer[] = []
  const add = (body: string, stream?: Buffer) => {
    const parts = [Buffer.from(`${objects.length + 1} 0 obj\n${body}\n`)]
    const stored = stream && (encryption ? encryption.stream(objects.length + 1, stream) : stream)
    if (stored) parts.push(Buffer.from('stream\n'), stored, Buffer.from('\nendstream\n'))
    parts.push(Buffer.from('endobj\n'))
    objects.push(Buffer.concat(parts))
    return objects.length
  }
  add('<< /Type /Catalog /Pages 2 0 R >>')
  objects.push(Buffer.alloc(0)) // the page tree, filled in below
  const kids: number[] = []
  let seed = 0
  for (const pictures of pages) {
    const names: string[] = []
    const draw: string[] = []
    pictures.forEach((picture, i) => {
      const raster = pixels(picture, ++seed)
      let smask = ''
      if (picture.mask) {
        const opacity = Buffer.alloc(picture.width * picture.height, 255)
        if (picture.mask === 'clear') {
          raster.fill(0, 0, Math.floor(raster.length * 0.9))
          opacity.fill(0, 0, Math.floor(opacity.length * 0.9))
        }
        const alpha = deflateSync(opacity)
        smask = `/SMask ${add(
          `<< /Type /XObject /Subtype /Image /Width ${picture.width} /Height ${picture.height} ` +
          `/ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${alpha.length} >>`,
          alpha,
        )} 0 R `
      }
      const data = deflateSync(raster)
      const id = add(
        `<< /Type /XObject /Subtype /Image /Width ${picture.width} /Height ${picture.height} ${smask}` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${data.length} >>`,
        data,
      )
      names.push(`/I${i} ${id} 0 R`)
      const [x, y, w, h] = picture.box
      draw.push(`q ${picture.matrix ?? `${w} 0 0 ${h} ${x} ${y}`} cm /I${i} Do Q`)
    })
    const content = Buffer.from(draw.join('\n'))
    const contentId = add(`<< /Length ${content.length} >>`, content)
    kids.push(add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] ${cropBox ? `/CropBox [${cropBox}] ` : ''}/Contents ${contentId} 0 R ` +
      `/Resources << /XObject << ${names.join(' ')} >> >> >>`,
    ))
  }
  objects[1] = Buffer.from(
    `2 0 obj\n<< /Type /Pages /Count ${kids.length} /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] >>\nendobj\n`,
  )
  const encrypt = encryption ? add(encryption.dictionary) : undefined
  const chunks = [Buffer.from('%PDF-1.4\n')]
  const offsets: number[] = []
  let offset = chunks[0]!.length
  for (const object of objects) {
    offsets.push(offset)
    chunks.push(object)
    offset += object.length
  }
  const xref = offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')
  chunks.push(Buffer.from(
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${xref}` +
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R ${encrypt ? `/Encrypt ${encrypt} 0 R /ID ${encryption!.fileId} ` : ''}>>\nstartxref\n${offset}\n%%EOF`,
  ))
  return Buffer.concat(chunks)
}

describe('extractPdfPhotos with scanned pages', () => {
  let destDir = ''
  afterEach(async () => {
    await rm(destDir, { recursive: true, force: true })
  })

  const page = (sheet: boolean): Picture => ({ width: 900, height: 1200, sheet, box: [0, 0, 600, 800] })

  it('drops full-page text scans on every page, keeps photos and small plans', async () => {
    const plan: Picture = { width: 800, height: 500, sheet: true, box: [100, 500, 300, 190] }
    const photo: Picture = { width: 800, height: 600, sheet: false, box: [100, 100, 400, 300] }
    vi.mocked(fetchPdfBuffer).mockResolvedValue(pdfWith([[page(true)], [page(true)], [photo, plan], [page(false)], [page(true)]]))
    destDir = await mkdtemp(join(tmpdir(), 'page-scans-'))

    const files = await extractPdfPhotos('https://example.test/gutachten.pdf', { destDir })

    expect(files).toHaveLength(3)
  })
})

describe('extractPdfPhotos with pictures the page turns', () => {
  let destDir = ''
  afterEach(async () => {
    await rm(destDir, { recursive: true, force: true })
  })

  /** Width and height from the frame header of a JPEG. */
  function jpegSize(bytes: Buffer): [number, number] {
    for (let at = 2; at < bytes.length; at += 2 + bytes.readUInt16BE(at + 2)) {
      if (bytes[at + 1]! >= 0xc0 && bytes[at + 1]! <= 0xc2) return [bytes.readUInt16BE(at + 7), bytes.readUInt16BE(at + 5)]
    }
    throw new Error('no frame header')
  }

  // A landscape raster of 900 x 600, shown on a page other than the first.
  async function shown(matrix: string, cropBox?: string, noCopy = false): Promise<{ name: string; size: [number, number] }> {
    const cover: Picture = { width: 800, height: 600, sheet: false, box: [100, 100, 400, 300] }
    const turned: Picture = { width: 900, height: 600, sheet: false, box: [0, 0, 0, 0], matrix }
    vi.mocked(fetchPdfBuffer).mockResolvedValue(pdfWith([[cover], [turned]], cropBox, noCopy))
    destDir = await mkdtemp(join(tmpdir(), 'zvg-turned-'))
    const names = await extractPdfPhotos('/test.pdf', { destDir })
    const name = names.find((n) => n.endsWith('.jpg'))!
    return { name, size: name ? jpegSize(await readFile(join(destDir, name))) : [0, 0] }
  }

  it('takes a picture turned by 90 degrees as the page shows it, at its own resolution', async () => {
    const { size: [width, height] } = await shown('0 450 -300 0 450 100')

    expect(Math.abs(width - 600)).toBeLessThanOrEqual(2)
    expect(Math.abs(height - 900)).toBeLessThanOrEqual(2)
  })

  it('turns the pictures of a document that forbids copying', async () => {
    const { size: [width, height] } = await shown('0 450 -300 0 450 100', undefined, true)

    expect(height).toBeGreaterThan(width)
  })

  it('cuts the same picture from a page with a crop box', async () => {
    const plain = await shown('0 450 -300 0 450 100')
    await rm(destDir, { recursive: true, force: true })
    const cropped = await shown('0 450 -300 0 450 100', '50 50 550 750')

    // Content-addressed names: the same pixels give the same name.
    expect(cropped.name).toBe(plain.name)
  })

  it('takes a picture both turned and mirrored as the page shows it', async () => {
    const { size: [width, height] } = await shown('0 450 300 0 150 100')

    expect(height).toBeGreaterThan(width)
  })

  it('renders a picture turned upside down instead of taking the stored raster', async () => {
    const { name, size: [width, height] } = await shown('-450 0 0 -300 525 400')

    expect(name).toBeDefined()
    expect(Math.abs(width - 900)).toBeLessThanOrEqual(2)
    expect(Math.abs(height - 600)).toBeLessThanOrEqual(2)
  })
})

describe('extractPdfPhotos with see-through layers', () => {
  let destDir = ''
  afterEach(async () => {
    await rm(destDir, { recursive: true, force: true })
  })

  it('drops a watermark layer, which is black without its transparency', async () => {
    const photo: Picture = { width: 800, height: 600, sheet: false, box: [100, 100, 400, 300] }
    const watermark: Picture = { width: 900, height: 700, sheet: false, box: [50, 400, 300, 233], mask: 'clear' }
    vi.mocked(fetchPdfBuffer).mockResolvedValue(pdfWith([[photo], [photo, watermark]]))
    destDir = await mkdtemp(join(tmpdir(), 'zvg-layers-'))

    const files = await extractPdfPhotos('/test.pdf', { destDir })

    expect(files).toHaveLength(2)
  })

  it('keeps a mostly white plan and a dark photo whose masks hide nothing', async () => {
    const plan: Picture = { width: 900, height: 700, sheet: true, box: [50, 400, 300, 233], mask: 'opaque' }
    const cellar: Picture = { width: 800, height: 600, sheet: false, box: [100, 100, 400, 300], mask: 'opaque' }
    vi.mocked(fetchPdfBuffer).mockResolvedValue(pdfWith([[cellar], [plan]]))
    destDir = await mkdtemp(join(tmpdir(), 'zvg-layers-'))

    const files = await extractPdfPhotos('/test.pdf', { destDir })

    expect(files).toHaveLength(2)
  })
})

// The faked recognition reads "text" on pictures 1000 px wide, nothing elsewhere.
describe('extractPdfPhotos with photographed document pages', () => {
  let destDir = ''
  beforeEach(() => {
    vi.mocked(countImageWords).mockImplementation(async (path) => ((await widthOf(path)) === 1000 ? 120 : 0))
  })
  afterEach(async () => {
    vi.mocked(countImageWords).mockReset()
    await rm(destDir, { recursive: true, force: true })
  })

  const widthOf = async (path: string) => (await readFile(path)).readUInt32BE(16)
  const picture = (width: number, colour = false): Picture =>
    ({ width, height: 600, sheet: false, colour, box: [100, 100, 400, 300] })
  const text = picture(1000)
  const plan = picture(800)
  const photo = picture(900, true)

  async function widths(pages: Picture[][], maxPhotos?: number): Promise<number[]> {
    vi.mocked(fetchPdfBuffer).mockResolvedValue(pdfWith(pages))
    destDir = await mkdtemp(join(tmpdir(), 'zvg-textpages-'))
    const names = await extractPdfPhotos('/test.pdf', { destDir, country: 'at', maxPhotos })
    const found = await Promise.all(names.map((name) => widthOf(join(destDir, name))))
    return found.sort((a, b) => a - b)
  }

  it('drops pictures full of words, whatever share of the page they fill', async () => {
    expect(await widths([[photo], [plan], [text]])).toEqual([800, 900])
  })

  it('also drops colourless pictures of a document that is mostly text pages', async () => {
    expect(await widths([[photo], [plan], [text], [text], [text], [text], [text]])).toEqual([900])
  })

  it('keeps them where only a few pages are text', async () => {
    expect(await widths([[photo], [plan], [text], [text]])).toEqual([800, 900])
  })

  it('checks no more than 100 pictures of one PDF, also with room left in the gallery', async () => {
    const pages = Array.from({ length: 102 }, (_, i) => [i < 98 ? text : photo])

    expect(await widths(pages)).toEqual([900, 900])
    expect(countImageWords).toHaveBeenCalledTimes(100)
  }, 120_000)

  it('reads no further once the gallery is full', async () => {
    expect(await widths([[photo], [plan], [picture(700, true)]], 1)).toEqual([900])
    expect(countImageWords).toHaveBeenCalledTimes(1)
  })
})
