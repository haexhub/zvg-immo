import type { LocationContext, LocationNoiseObservation } from '~/types/auction'
import { applyAirQuality } from './cams-air-quality'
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
// A carried-over value must bring what its enhancer derived from it (risk
// signal, attribution), so air quality and climate normals are re-applied here.
// Noise is not: its quality penalty must be applied once over all layers, which
// eea-environmental-noise.ts does itself with the previous observations.
export function mergeLocationContextWithPrevious(
  context: LocationContext,
  previous: LocationContext | null,
): LocationContext {
  if (!previous) return context
  const { airQuality, climateNormals, reportedNoise } = previous.environment
  let merged = context
  if (!merged.environment.airQuality && airQuality) merged = applyAirQuality(merged, airQuality)
  if (!merged.environment.climateNormals && climateNormals) merged = applyClimateNormals(merged, climateNormals)
  return {
    ...merged,
    environment: {
      ...merged.environment,
      reportedNoise: mergeNoiseObservations(merged.environment.reportedNoise, reportedNoise),
    },
  }
}

export function mergeNoiseObservations(
  fresh: LocationNoiseObservation[] | undefined,
  previous: LocationNoiseObservation[] | undefined,
): LocationNoiseObservation[] {
  const byKey = new Map<string, LocationNoiseObservation>()
  for (const observation of previous ?? []) byKey.set(`${observation.source}:${observation.indicator}`, observation)
  for (const observation of fresh ?? []) byKey.set(`${observation.source}:${observation.indicator}`, observation)
  return [...byKey.values()]
}
