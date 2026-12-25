/** Kind, areas, rooms and hearing time from the court's sale order. */

export interface BaFacts {
  title: 'Stan' | 'Kuća' | 'Poslovni prostor' | 'Zemljište' | 'Nekretnina'
  livingAreaSqm: number | null
  landAreaSqm: number | null
  rooms: number | null
}

const AREA = String.raw`(?:površin\p{L}*|površinje)(?: od)? (\d[\d.,]*)\s?m\s?[2²]?(?![\p{L}\d])`
const APARTMENT = /(?<!\p{L})(?:(jedno|dvo|tro|četvoro|peto)sob\p{L}+ )?stan(?:a|u)?(?!\p{L})/giu
const ROOMS: Record<string, number> = { jedno: 1, dvo: 2, tro: 3, četvoro: 4, peto: 5 }
const HOUSE = /stamben\p{L}+(?: \(?stan\p{L}*\)?)? (?:zgrad|objek)|(?<!\p{L})kuć[aeu](?!\p{L})/iu
const BUSINESS = /poslovn\p{L}+ (?:prostor|objek|zgrad)/iu
const LAND = /(?<!\p{L})(?:njiv|oranic|livad|šum|voćnjak|šljivik|pašnjak|zemljišt)/iu
/** A part of the property is sold ("sa dijelom od 1/2"). */
const SHARE = /(?:dijel\p{L}*|udi[ej]\p{L}*)(?: od)? (\d+)\/(\d+)/giu

function parseArea(raw: string): number | null {
  const s = raw.replace(/[.,]+$/, '')
  const n = Number(/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s) ? s.replace(/\./g, '').replace(',', '.') : s.replace(',', '.'))
  return Number.isFinite(n) && n > 0 ? n : null
}

function only(values: (number | null)[]): number | null {
  const distinct = [...new Set(values.filter((v): v is number => v != null))]
  return distinct.length === 1 ? distinct[0]! : null
}

export function parseBaFacts(body: string | null): BaFacts {
  const text = (body ?? '').replace(/\s+/g, ' ').replace(/m 2(?!\d)/g, 'm2')
  const apartments = [...text.matchAll(APARTMENT)]
  const flatAreas = apartments.map((m) => {
    const clause = text.slice(m.index, m.index + 120).split(/;|zgrad|objek|parcel/iu)[0]!
    return parseArea(new RegExp(AREA, 'iu').exec(clause)?.[1] ?? '')
  })
  const rooms = only(apartments.map((m) => ROOMS[m[1]?.toLowerCase() ?? ''] ?? null))
  const whole = [...text.matchAll(SHARE)].every((m) => m[1] === m[2])

  const title = flatAreas.some((a) => a != null)
    ? 'Stan'
    : HOUSE.test(text)
      ? 'Kuća'
      : BUSINESS.test(text)
        ? 'Poslovni prostor'
        : LAND.test(text)
          ? 'Zemljište'
          : 'Nekretnina'

  // A parcel total is stated as "ukupne površine"; otherwise only a lone area
  // of a piece of land is unambiguous.
  const totals = [...text.matchAll(new RegExp(`ukupn\\p{L}+ ${AREA}`, 'giu'))].map((m) => parseArea(m[1]!))
  const areas = [...text.matchAll(new RegExp(AREA, 'giu'))].map((m) => parseArea(m[1]!))
  let land: number | null = null
  if (title !== 'Stan') {
    if (totals.length) land = only(totals)
    else if (title === 'Zemljište' && areas.length === 1) land = areas[0]!
  }

  return {
    title,
    livingAreaSqm: whole ? only(flatAreas) : null,
    landAreaSqm: whole ? land : null,
    rooms: whole && title === 'Stan' ? rooms : null,
  }
}

/** The hearing time next to the sale date ("dana 18.03.2027. godine u 08,30 časova"). */
export function parseBaTime(body: string | null, date: string): string | null {
  const escaped = date.replace(/\./g, '\\.')
  const m = new RegExp(String.raw`${escaped}[^;]{0,80}?\bu (\d{1,2})[.,:](\d{2}) ?(?:časova|sati|h\b)`, 'u').exec(
    (body ?? '').replace(/\s+/g, ' '),
  )
  return m && Number(m[1]) < 24 ? `${m[1]!.padStart(2, '0')}:${m[2]}` : null
}
