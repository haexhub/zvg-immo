// Continues a geo_features build or a measuring run that a restart cut off.

import { startGeoRebuild } from '../utils/tasks/geo-rebuild'

// Deploys often come in series; only a process that stays up this long resumes.
const RESUME_DELAY_MS = 5 * 60 * 1000

export default defineNitroPlugin(() => {
  if (process.env.ZVG_SKIP_BOOT_TASKS) return
  // Refused while the daily measuring run is on, which would not continue a
  // build: try again once it is over.
  const resume = () => {
    if (!startGeoRebuild({ resume: true })) setTimeout(resume, RESUME_DELAY_MS)
  }
  setTimeout(resume, RESUME_DELAY_MS)
})
