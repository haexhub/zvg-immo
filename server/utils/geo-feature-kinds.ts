// Which OSM tags count as which geo_features kind (GIS WP-4). Read by
// server/tasks/build-geo-features.ts, which builds the kinds in this order.

import { createHash } from 'node:crypto'

// A marked piste alone does not distinguish a mountain resort from a ski
// hall or an artificial slope in flat country. This uses the same 300m peak
// definition as the `peak` kind below, so both filters share one terrain rule.
const SKI_DOWNHILL_MOUNTAIN_CONTEXT_METERS = 25_000

export interface KindMapping {
  kind: string
  /** SQL boolean expression over `osm_local_elements o`, ANDed/ORed as documented. */
  where: string | ((epoch: number) => string)
}

// docs/plans/2026-08-04-gis-wp4-geo-features.md's kind-mapping table, applied
// verbatim. `ski_area` through `tourism_supply` reference OSM tags that
// osm_local_elements does not import yet (the Lua filter is multipolygon-only
// and never wrote landuse/leisure/route/tourism/historic tags for anything
// but the existing five kinds below) — see WP-6. The mapping is defined in
// full anyway, on purpose: those kinds simply build empty until the reimport
// lands, instead of this file needing a second pass later.
export const KIND_MAPPINGS: KindMapping[] = [
  {
    // "Am Meer" must not mean "am See": the Bodensee or Gardasee is a lake,
    // and only `lake` below may match it. Two earlier tags in this mapping
    // broke that, both because the OSM tag is not sea-specific:
    //   - `natural=beach` marks beach material (sand/shingle) along lakes and
    //     rivers as often as along the coast — Bavaria alone has hundreds
    //     (Isar, Donau, Alpine lakes), which made `sea` match almost
    //     everywhere in Germany. `swimming` below covers beaches on their own
    //     terms.
    //   - `natural=bay`/`strait` likewise describe a shape, not a water body:
    //     of Germany's 232 named bays nearly all are inland-lake bays
    //     (Chiemsee's "Feldwieser Bucht", Walchensee, Tegernsee's "Egerner
    //     Bucht", and the Bodensee arms "Überlinger See"/"Gnadensee"), with
    //     "Leybucht" about the only marine one. Dropping them loses no real
    //     coast, because `natural=coastline` encloses every marine bay and
    //     strait anyway — a house on the Leybucht or the Fehmarnsund is just
    //     as close to the coastline itself.
    //   - `water=lagoon` is the same story: it covers Baltic Bodden ("Oderhaff")
    //     but also inland ponds ("Allmeier Biotop", "Molenbecken"). The Bodden
    //     are coastline-enclosed too — an auction near Anklam still measures
    //     6.1km to the Peenestrom coastline without it.
    // What remains is sea-only by definition, and coastline is well mapped in
    // every imported country (SE 79.5k, DE 1.4k, BG 195 elements).
    kind: 'sea',
    where: `(o.tags ->> 'natural' = 'coastline'
      OR o.tags ->> 'water' = 'sea'
      OR o.tags ->> 'place' IN ('sea', 'ocean'))`,
  },
  {
    // Excludes river/stream/canal/ditch water polygons: natural=water alone
    // also covers river surface area, which would otherwise show up as a
    // false "lake nearby" (the pitfall the WP-4 doc calls out explicitly).
    kind: 'lake',
    where: `(o.tags ->> 'natural' = 'water'
      AND COALESCE(o.tags ->> 'water', '') NOT IN ('river', 'stream', 'canal', 'ditch'))`,
  },
  {
    kind: 'river',
    where: `(o.tags ->> 'waterway' IN ('river', 'canal'))`,
  },
  {
    // `natural=peak` alone matches any locally highest point OSM mappers
    // bothered to tag — including sub-100m mounds on the North German Plain
    // (e.g. a 20m rise near Hamburg), which made nearMountain match almost
    // everywhere in flat regions too. Real German/Alpine mountains are
    // reliably tagged with `ele`; a 300m floor keeps the Mittelgebirge and
    // Alps while dropping flatland "peaks" — `ele` is absolute elevation,
    // not topographic prominence (which OSM rarely tags), so this is an
    // approximation, not exact. A peak missing `ele` entirely is treated as
    // unqualified rather than assumed real.
    kind: 'peak',
    where: `(o.tags ->> 'natural' = 'peak'
      AND o.tags ->> 'ele' ~ '^-?[0-9]+(\\.[0-9]+)?$'
      AND (o.tags ->> 'ele')::numeric >= 300)`,
  },
  {
    // `aeroway=aerodrome` alone matches every mapped airfield, including
    // gliding and general-aviation strips — Germany has 742 of them, dense
    // enough that nearAirport barely excluded anything (an auction in Zwickau
    // counted as 2.9km from "Flugplatz Zwickau", an `aerodrome=airsport`
    // club strip). Requiring an `iata` code was the first narrowing, but 84
    // German aerodromes carry one, including island air taxi strips like
    // "Flugplatz Baltrum"/"Juist"/"Langeoog" and the military "Fliegerhorst
    // Jagel" — not what someone searching for an airport means.
    // `aerodrome`/`aerodrome:type` = international is OSM's own marker for
    // scheduled international traffic and yields exactly the 22 real German
    // airports (FRA, MUC, BER, DUS, HAM, STR, CGN, …). It is a stricter tag
    // and less universally applied than `iata` (SE 8, BG 3), so a few
    // genuinely international airports may be missed until mappers add it —
    // deliberately preferred over the false positives, since an unmatched
    // airport only narrows results while a club strip widens them to
    // everything.
    kind: 'airport',
    where: `(o.tags ->> 'aeroway' = 'aerodrome'
      AND (o.tags ->> 'aerodrome' = 'international'
        OR o.tags ->> 'aerodrome:type' = 'international'))`,
  },
  {
    // Feeds the WP-8 leisure-tourism profile's "any ski area nearby"
    // criterion (leisure-tourism-profile.ts), which deliberately doesn't
    // care which piste type — see ski_downhill/ski_nordic below for the
    // search filter's more specific split.
    kind: 'ski_area',
    where: `(o.tags ->> 'landuse' = 'winter_sports'
      OR o.tags ? 'piste:type'
      OR o.tags ->> 'aerialway' IN ('gondola', 'chair_lift', 'cable_car', 'drag_lift'))`,
  },
  {
    // "Bergabfahrt" means an outdoor piste in mountain terrain — not merely
    // a lift, and not an indoor ski hall or an artificial slope in flat
    // country. `piste:type=downhill` by itself includes SnowWorld Bispingen
    // and the Alpincenter Wittenburg, both within 100km of Hamburg. A nearby
    // qualified peak is the same conservative terrain proxy used by `peak`
    // above; 25km covers a resort's valley-to-summit extent while excluding
    // these flatland facilities. landuse=winter_sports stays excluded because
    // it says nothing about the piste type.
    kind: 'ski_downhill',
    //
    // Reads the peaks this same build has just written (`peak` comes earlier
    // in this list): looking them up in osm_local_elements means going through
    // every building within 25km of every piste.
    where: (epoch) => `(o.tags ->> 'piste:type' = 'downhill'
      AND COALESCE(o.tags ->> 'indoor', '') NOT IN ('yes', 'true', '1')
      AND EXISTS (
        SELECT 1 FROM geo_features AS p
        WHERE p.kind = 'peak' AND p.features_epoch = ${epoch}
          AND ST_DWithin(p.geom_3035, ST_Transform(o.geom, 3035), ${SKI_DOWNHILL_MOUNTAIN_CONTEXT_METERS})
      ))`,
  },
  {
    // "Langlauf" — OSM's piste:type=nordic is the cross-country-specific tag.
    kind: 'ski_nordic',
    where: `(o.tags ->> 'piste:type' = 'nordic')`,
  },
  {
    kind: 'swimming',
    where: `(o.tags ->> 'leisure' = 'swimming_area'
      OR o.tags ->> 'sport' = 'swimming'
      OR o.tags ->> 'natural' = 'beach'
      OR o.tags ->> 'amenity' IN ('public_bath', 'spa'))`,
  },
  {
    kind: 'marina',
    where: `(o.tags ->> 'leisure' IN ('marina', 'slipway'))`,
  },
  {
    // Not importable yet (WP-6): route relations are dropped entirely by
    // today's Lua filter (multipolygon-only, see the architecture doc).
    kind: 'hiking_route',
    where: `(o.tags ->> 'route' = 'hiking' OR o.tags ? 'sac_scale')`,
  },
  {
    // Not importable yet (WP-6).
    kind: 'mtb_route',
    where: `(o.tags ->> 'route' = 'mtb'
      OR o.tags ->> 'mtb' IN ('yes', 'designated')
      OR o.tags ? 'mtb:scale')`,
  },
  {
    // Not importable yet (WP-6).
    kind: 'paddling',
    where: `(o.tags ->> 'canoe' IN ('yes', 'designated') OR o.tags ? 'whitewater')`,
  },
  {
    kind: 'fishing',
    where: `(o.tags ->> 'leisure' = 'fishing'
      OR o.tags ->> 'sport' = 'fishing'
      OR o.tags ->> 'fishing' = 'yes')`,
  },
  {
    // `historic=memorial`/`archaeological_site` deliberately excluded: verified
    // live against prod (2026-08-15, WP-8 calibration) that they make up ~55%
    // of all matches (93.8k/196.7k memorial alone — a war memorial in nearly
    // every village) and turn the per-auction density count bimodal — 75% of
    // a random sample had zero attractions within 30km, the rest jumped
    // straight to the thousands, with almost nothing in between. Dropping
    // just these two tags produces a smooth, usable distribution (median 105,
    // p90 ~252 in the same sample) without losing genuinely visit-worthy
    // sights (museum/viewpoint/zoo/theme_park/castle/monument all kept).
    kind: 'attraction',
    where: `(COALESCE(o.tags ->> 'historic', '') NOT IN ('memorial', 'archaeological_site')
      AND (o.tags ->> 'tourism' IN ('attraction', 'museum', 'viewpoint', 'theme_park', 'zoo')
        OR o.tags ->> 'historic' IN ('castle', 'monument', 'fort')))`,
  },
  {
    // Not importable yet (WP-6).
    kind: 'tourism_supply',
    where: `(o.tags ->> 'tourism' IN ('camp_site', 'caravan_site', 'hotel', 'guest_house', 'apartment', 'alpine_hut')
      OR o.tags ->> 'leisure' IN ('golf_course', 'water_park', 'nature_reserve'))`,
  },
]

// Transform before subdivide, not after (subdividing in 4326 first and then
// projecting introduces inaccuracies at segment boundaries — see the WP-4
// doc's pitfalls section). MakeValid guards against self-intersecting OSM
// polygons breaking ST_Subdivide. Points/multipoints skip both MakeValid and
// ST_Subdivide entirely: subdividing a point is a no-op that only costs time.
export const GEOMETRY_PIECE_JOIN = `
  CROSS JOIN LATERAL (
    SELECT CASE
      WHEN GeometryType(o.geom) IN ('POINT', 'MULTIPOINT') THEN ARRAY[ST_Transform(o.geom, 3035)]
      ELSE (SELECT array_agg(piece) FROM ST_Subdivide(ST_Transform(ST_MakeValid(o.geom), 3035), 128) AS piece)
    END AS pieces
  ) _pieces
  CROSS JOIN LATERAL unnest(_pieces.pieces) AS geom_3035
`

export function kindWhere(mapping: KindMapping, epoch: number): string {
  return typeof mapping.where === 'string' ? mapping.where : mapping.where(epoch)
}

/** Changes with the rules above: kinds built under other rules must not end up
 *  in the same epoch. */
export const GEO_FEATURES_DEFINITION = createHash('sha256')
  .update(JSON.stringify([GEOMETRY_PIECE_JOIN, ...KIND_MAPPINGS.map((mapping) => [mapping.kind, kindWhere(mapping, 0)])]))
  .digest('hex').slice(0, 16)
