import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { extractPdfPhotos } from './pdf-images'
import { fetchPdfBuffer } from './pdf-text'

vi.mock('./pdf-text', () => ({ fetchPdfBuffer: vi.fn() }))

interface Picture { width: number; height: number; sheet: boolean; box: [number, number, number, number] }

/** A "sheet" is white with a few dark lines like a text page; the rest is a
 *  mid-tone gradient like a photo. `seed` keeps the rasters distinct. */
function pixels({ width, height, sheet }: Picture, seed: number): Buffer {
  const out = Buffer.alloc(width * height * 3)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = sheet ? (y % 40 < 4 && x > seed ? 40 : 250) : 60 + ((x + y + seed * 7) % 120)
      out.fill(v, (y * width + x) * 3, (y * width + x) * 3 + 3)
    }
  }
  return out
}

/** A PDF with one 600 x 800 pt page per entry, each placing its pictures. */
function pdfWith(pages: Picture[][]): Buffer {
  const objects: Buffer[] = []
  const add = (body: string, stream?: Buffer) => {
    const parts = [Buffer.from(`${objects.length + 1} 0 obj\n${body}\n`)]
    if (stream) parts.push(Buffer.from('stream\n'), stream, Buffer.from('\nendstream\n'))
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
      const data = deflateSync(pixels(picture, ++seed))
      const id = add(
        `<< /Type /XObject /Subtype /Image /Width ${picture.width} /Height ${picture.height} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${data.length} >>`,
        data,
      )
      names.push(`/I${i} ${id} 0 R`)
      const [x, y, w, h] = picture.box
      draw.push(`q ${w} 0 0 ${h} ${x} ${y} cm /I${i} Do Q`)
    })
    const content = Buffer.from(draw.join('\n'))
    const contentId = add(`<< /Length ${content.length} >>`, content)
    kids.push(add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents ${contentId} 0 R ` +
      `/Resources << /XObject << ${names.join(' ')} >> >> >>`,
    ))
  }
  objects[1] = Buffer.from(
    `2 0 obj\n<< /Type /Pages /Count ${kids.length} /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] >>\nendobj\n`,
  )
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
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${offset}\n%%EOF`,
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
