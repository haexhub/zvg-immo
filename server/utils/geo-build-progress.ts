// Remembers how far a geo_features build has got until it ends. A restart kills
// the build without ending it, so a note that outlives its process lets the
// boot plugin continue it instead of scanning all of osm_local_elements again.

import { eq } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { appSettings } from '../db/schema'
import { upsertSetting } from './app-settings-store'

const UNFINISHED_BUILD_KEY = 'geo_features_unfinished_build'

// A build that keeps dying on the same kind must not repeat that on each boot.
const MAX_RESUMES_WITHOUT_PROGRESS = 3

// The kinds already built come from the OSM data of that time; mixing them with
// much newer data is worse than a fresh build.
const MAX_AGE_MS = 24 * 60 * 60 * 1000

export interface UnfinishedGeoBuild {
  epoch: number
  startedAt: string
  kindsDone: string[]
  /** Resumes since the last finished kind. */
  resumes: number
}

function isUnfinishedGeoBuild(value: unknown): value is UnfinishedGeoBuild {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  return typeof v.epoch === 'number' && typeof v.startedAt === 'string'
    && Array.isArray(v.kindsDone) && typeof v.resumes === 'number'
}

/** The build to continue, or null when there is none worth continuing. */
export async function readUnfinishedGeoBuild(db: NodePgDatabase, now = Date.now()): Promise<UnfinishedGeoBuild | null> {
  const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, UNFINISHED_BUILD_KEY))
  const build = row?.value
  if (!isUnfinishedGeoBuild(build)) return null
  if (build.resumes >= MAX_RESUMES_WITHOUT_PROGRESS || !(now - Date.parse(build.startedAt) < MAX_AGE_MS)) {
    console.log(`[build-geo-features] not resuming epoch ${build.epoch}: too old or interrupted too often`)
    return null
  }
  return build
}

export async function saveUnfinishedGeoBuild(db: NodePgDatabase, build: UnfinishedGeoBuild): Promise<void> {
  await upsertSetting(db, UNFINISHED_BUILD_KEY, build)
}

/** Best-effort: it runs in a `finally` and must not hide the original error. */
export async function clearUnfinishedGeoBuild(db: NodePgDatabase): Promise<void> {
  try {
    await upsertSetting(db, UNFINISHED_BUILD_KEY, {})
  } catch (err) {
    console.warn(`[build-geo-features] clearing the build note failed: ${(err as Error).message}`)
  }
}
