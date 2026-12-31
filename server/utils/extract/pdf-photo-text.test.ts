import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { confidentWords, countImageWords, isNearGrey } from './pdf-photo-text'

const row = (level: number, conf: number, text: string) =>
  [level, 1, 1, 1, 1, 1, 0, 0, 10, 10, conf, text].join('\t')

describe('confidentWords', () => {
  it('counts recognised words, not noise', () => {
    const tsv = [
      'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext',
      row(4, -1, ''),
      row(5, 96.3, 'Bescheid'),
      row(5, 60, 'Über'),
      row(5, 59, 'unsicher'),
      row(5, 95, 'ab'),
      row(5, 95, '12345'),
    ].join('\n')
    expect(confidentWords(tsv)).toBe(2)
  })
})

describe('isNearGrey', () => {
  const ppm = (rgb: [number, number, number]) =>
    Buffer.concat([Buffer.from('P6\n10 10\n255\n'), Buffer.from(Array.from({ length: 100 }, () => rgb).flat())])

  it('tells paper and line drawings from colour pictures', () => {
    expect(isNearGrey(ppm([180, 176, 170]))).toBe(true)
    expect(isNearGrey(ppm([150, 110, 70]))).toBe(false)
  })

  it('takes a grey raster for grey', () => {
    expect(isNearGrey(Buffer.concat([Buffer.from('P5\n10 10\n255\n'), Buffer.alloc(100, 128)]))).toBe(true)
  })
})

describe('countImageWords', () => {
  it('asks for orientation detection, so sideways pages are read too', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'zvg-fake-tesseract-'))
    const log = join(dir, 'log')
    const bin = join(dir, 'tesseract')
    await writeFile(bin, `#!/bin/sh\necho "$@" >> ${log}\n`)
    await chmod(bin, 0o755)
    vi.stubEnv('PATH', `${dir}${delimiter}${process.env.PATH}`)
    try {
      await countImageWords('x.jpg', 'eng', 'orientation')
      expect(await readFile(log, 'utf8')).toContain('--psm 1 ')
    } finally {
      vi.unstubAllEnvs()
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('runs no more than two recognitions at once', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'zvg-fake-tesseract-'))
    const log = join(dir, 'log')
    const bin = join(dir, 'tesseract')
    await writeFile(bin, `#!/bin/sh\necho + >> ${log}\nsleep 0.2\necho - >> ${log}\n`)
    await chmod(bin, 0o755)
    vi.stubEnv('PATH', `${dir}${delimiter}${process.env.PATH}`)
    try {
      const found = await Promise.all([1, 2, 3, 4, 5].map((i) => countImageWords('x.jpg', 'eng', `limit-${i}`)))
      expect(found).toEqual([0, 0, 0, 0, 0])
      let running = 0
      let most = 0
      for (const mark of (await readFile(log, 'utf8')).trim().split('\n')) {
        running += mark === '+' ? 1 : -1
        most = Math.max(most, running)
      }
      expect(most).toBe(2)
    } finally {
      vi.unstubAllEnvs()
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('recognises a picture once when several auctions ask at the same time', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'zvg-fake-tesseract-'))
    const log = join(dir, 'log')
    const bin = join(dir, 'tesseract')
    await writeFile(bin, `#!/bin/sh\necho run >> ${log}\nsleep 0.2\n`)
    await chmod(bin, 0o755)
    vi.stubEnv('PATH', `${dir}${delimiter}${process.env.PATH}`)
    try {
      const found = await Promise.all([1, 2, 3, 4].map(() => countImageWords('x.jpg', 'eng', 'shared')))
      expect(found).toEqual([0, 0, 0, 0])
      expect(await readFile(log, 'utf8')).toBe('run\n')
    } finally {
      vi.unstubAllEnvs()
      await rm(dir, { recursive: true, force: true })
    }
  })
})
