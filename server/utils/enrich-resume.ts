// Remembers an automatic enrich run until it ends. A restart kills the run
// without ending it, so a marker that outlives its process means unfinished
// work the boot plugin can pick up instead of waiting for the next cron tick.

import { readSetting, writeSetting } from './app-settings-store'
import { getPool } from './db'

const UNFINISHED_RUN_KEY = 'enrich_unfinished_run'

// Every resumed run crawls the portals again. A run that keeps dying (deploy
// series, OOM) must not repeat that on each boot; after this many resumes in a
// row the next cron tick takes over.
const MAX_RESUMES = 2
// A run that stayed up this long is no crash loop: it saved its progress per
// auction, so a later interruption starts the count again. A full run takes
// many hours and several deploys can hit it on one day.
const STABLE_RUN_MS = 30 * 60_000

let stableTimer: ReturnType<typeof setTimeout> | undefined

/** Marks an automatic run as unfinished. Best-effort: without the marker the
 *  run still works, it just cannot be resumed. */
export async function markEnrichRunStarted(resumes = 0): Promise<void> {
  await writeMarker({ resumes })
  clearTimeout(stableTimer)
  stableTimer = setTimeout(() => void writeMarker({ resumes: 0 }), STABLE_RUN_MS)
  stableTimer.unref?.()
}

/** Clears the marker once the run ended, successfully or with an error. */
export async function markEnrichRunEnded(): Promise<void> {
  clearTimeout(stableTimer)
  await writeMarker({})
}

/** The number of this resume (1 = first), or null when no run is unfinished
 *  or it was interrupted too often in quick succession. */
export async function nextEnrichResume(): Promise<number | null> {
  const db = getPool()
  if (!db) return null
  const value = (await readSetting(db, UNFINISHED_RUN_KEY))?.value
  if (!value || typeof value !== 'object' || !('resumes' in value) || typeof value.resumes !== 'number') return null
  if (value.resumes >= MAX_RESUMES) {
    console.log(`[enrich-resume] run was interrupted again after ${value.resumes} resumes — leaving it to the cron`)
    return null
  }
  return value.resumes + 1
}

async function writeMarker(value: { resumes?: number }): Promise<void> {
  try {
    const db = getPool()
    if (db) await writeSetting(db, UNFINISHED_RUN_KEY, value)
  } catch (err) {
    console.warn(`[enrich-resume] marker write failed: ${(err as Error).message}`)
  }
}
