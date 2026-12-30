/** Platforms whose price is an official (tax) valuation rather than an
 *  appraisal made for the auction: it is labelled as such, and nothing else
 *  may stand in for it. */
const OFFICIAL_VALUE_PLATFORMS = new Set(['is-syslumenn'])

export function statesOfficialValue(platform: string): boolean {
  return OFFICIAL_VALUE_PLATFORMS.has(platform)
}
