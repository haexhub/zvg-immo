// Tells photographed or scanned document pages from pictures of a property.
// Appraisal enclosures (building files, house management) are camera shots of
// binder pages on a grey desk: neither mostly white nor page-sized, so only
// their words give them away. Without the `tesseract` binary nothing is judged.

import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const exec = promisify(execFile)

const MIN_WORD_CONFIDENCE = 60
const MIN_WORD_LENGTH = 3
/** In a sample of 275 rasters no photo reached one word, text pages had 40+. */
export const TEXT_PAGE_WORDS = 40
const OCR_TIMEOUT_MS = 30_000
/** Units of one building share their enclosures. */
const MAX_REMEMBERED = 20_000
/** Mean HSL saturation below which a raster is paper or a line drawing. */
const MAX_GREY_SATURATION = 0.12
const SAMPLES = 20_000

export function confidentWords(tsv: string): number {
  let words = 0
  for (const line of tsv.split('\n')) {
    const columns = line.split('\t')
    const text = columns[11] ?? ''
    if (columns[0] !== '5' || Number(columns[10]) < MIN_WORD_CONFIDENCE) continue
    if (text.length >= MIN_WORD_LENGTH && /\p{L}/u.test(text)) words++
  }
  return words
}

/** Enrich works on eight auctions at once, on a host with four cores. A call
 *  starved of one would time out and keep its page. */
const MAX_PARALLEL = 2
let running = 0
const waiting: (() => void)[] = []

async function inSlot<T>(run: () => Promise<T>): Promise<T> {
  if (running >= MAX_PARALLEL) await new Promise<void>((resolve) => waiting.push(resolve))
  else running++
  try {
    return await run()
  } finally {
    // A waiting call takes over the slot.
    const next = waiting.shift()
    if (next) next()
    else running--
  }
}

const remembered = new Map<string, number>()
// Lots of one appraisal are enriched side by side: without this each of them
// recognises the same pictures while the others are still at it.
const inFlight = new Map<string, Promise<number | null>>()
let tesseractMissing = false

/** Words tesseract reads on the picture, or null when it cannot tell. */
export async function countImageWords(path: string, languages: string, hash: string): Promise<number | null> {
  const key = `${languages}:${hash}`
  const known = remembered.get(key)
  if (known != null) return known
  if (tesseractMissing) return null
  // A shared attempt that failed is not taken over: each caller then tries itself.
  // Only awaited when there is one: an await before the set below would let
  // every concurrent caller start its own.
  const running = inFlight.get(key)
  if (running) {
    const shared = await running
    if (shared != null) return shared
  }
  const reading = recognise(path, languages, key).finally(() => inFlight.delete(key))
  inFlight.set(key, reading)
  return reading
}

async function recognise(path: string, languages: string, key: string): Promise<number | null> {
  try {
    const { stdout } = await inSlot(() =>
      // --psm 1 detects the orientation first: pages photographed sideways
      // otherwise read as having next to no words.
      exec('tesseract', [path, 'stdout', '-l', languages, '--psm', '1', 'tsv'], {
        timeout: OCR_TIMEOUT_MS,
        maxBuffer: 16 * 1024 * 1024,
        env: { ...process.env, OMP_THREAD_LIMIT: '1' },
      }),
    )
    const words = confidentWords(stdout)
    if (remembered.size >= MAX_REMEMBERED) remembered.delete(remembered.keys().next().value!)
    remembered.set(key, words)
    return words
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') tesseractMissing = true
    else console.warn(`[extract/pdf-photo-text] OCR failed: ${(err as Error).message.split('\n')[0]}`)
    return null
  }
}

/** Whether a binary PNM raster is (nearly) without colour. */
export function isNearGrey(pnm: Buffer): boolean {
  const header = /^P([56])\s+(\d+)\s+(\d+)\s+255\s/.exec(pnm.subarray(0, 64).toString('latin1'))
  if (!header || header[1] === '5') return true
  const pixels = Number(header[2]) * Number(header[3])
  const step = Math.max(1, Math.floor(pixels / SAMPLES))
  let total = 0
  let saturation = 0
  for (let p = 0; p < pixels; p += step) {
    const at = header[0].length + p * 3
    if (at + 3 > pnm.length) break
    const r = pnm[at]!, g = pnm[at + 1]!, b = pnm[at + 2]!
    const max = Math.max(r, g, b)
    const min = Math.min(r, g, b)
    const range = 255 - Math.abs(max + min - 255)
    saturation += range === 0 ? 0 : (max - min) / range
    total++
  }
  return total > 0 && saturation / total < MAX_GREY_SATURATION
}
