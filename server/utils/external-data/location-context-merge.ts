import type { LocationContext } from '~/types/auction'
import { applyAirQuality } from './cams-air-quality'
import { applyEnvironmentalNoise } from './eea-environmental-noise'
import { applyClimateNormals } from './open-meteo-climate'

// The three environment enhancers (cams-air-quality.ts, eea-environmental-
// noise.ts, open-meteo-climate.ts) only ever overwrite their own field on a
// successful fetch — a transient failure (rate limit, timeout, WAF block)
// leaves it untouched in the freshly-built context, which starts every run
// with none of the previous run's data. Without this merge, a single bad
// night wipes that field from the persisted enrichment until the provider
// happens to succeed again, which reads as coverage flapping up and down
// instead of staying flat or climbing.
//
// A carried-over value brings what its enhancer derives from it (risk signal,
// penalty, attribution), so it is re-applied here. `reportedNoise` is left
// undefined until the noise enhancer answers; an empty list is its answer "no
// contour here". When only some noise layers fail, the enhancer itself keeps
// the previous readings of those.
export function mergeLocationContextWithPrevious(
  context: LocationContext,
  previous: LocationContext | null,
): LocationContext {
  if (!previous) return context
  const { airQuality, climateNormals, reportedNoise } = previous.environment
  let merged = context
  if (!merged.environment.airQuality && airQuality) merged = applyAirQuality(merged, airQuality)
  if (!merged.environment.climateNormals && climateNormals) merged = applyClimateNormals(merged, climateNormals)
  if (!merged.environment.reportedNoise && reportedNoise) merged = applyEnvironmentalNoise(merged, reportedNoise)
  return merged
}
