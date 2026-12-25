// Both Bulgarian auction portals publish one unlabelled area next to a
// category name ("Двустаен апартамент", "Производствен имот"). Which area it
// is follows from the category only for units and bare land; for houses with a
// plot and for commercial property the announcement text has to say.

const LAND_CATEGORIES = ['земеделска земя', 'земеделски имот', 'парцел']

/** Single units: the figure is the unit's floor area. */
const UNIT_CATEGORY_RE =
  /^(?:(?:едно|дву|три|четири|много)стаен апартамент|ателие|таван|мезонет|стая|офис|магазин|гараж|паркомясто|етаж от къща)/

/** Above this a flat-sized unit's figure is a source typo (seen live: 10585 m²
 *  for a three-room flat). */
const SMALL_UNIT_RE = /апартамент|ателие|стая|офис/
const SMALL_UNIT_MAX_SQM = 500

/** The figure followed by a unit, or preceded by "площ" without one. */
const NUMBER_RE =
  /(?<![\d.,])(\d{1,3}(?: \d{3})+|\d+)(?:[.,](\d+))?(\s*(?:(?:\([^)]{0,200}\)|\/[^/]{0,200}\/)\s*)?(?:кв\.?\s?м|м2|m2|м²))?/g

/** No house named "with a plot" is this large: an unexplained figure from
 *  here on is the plot. */
const HOUSE_PLOT_RE = /^(?:къща с парцел|парцел с къща)/
const HOUSE_PLOT_MIN_SQM = 300

const BUILDING_WORDS = ['застроен', 'сграда', 'сгради', 'постройка', 'къща', 'апартамент', 'жилище', 'самостоятелен обект', 'хале', 'склад', 'цех', 'вила', 'гараж', 'магазин', 'навес']
const LAND_WORDS = ['поземлен', 'дворно място', 'упи', 'урегулиран', 'парцел', 'нива', 'земя', 'терен']

/** Phrases only used for a plot: cadastral zoning right after or before the
 *  figure, or "the whole with an area of". */
const PLOT_AFTER_RE = /^[^а-я]*(?:кв[^,;]{0,80}[,;.]?\s*(?:с )?)?(?:трайно предназначение|начин на трайно ползване)/
const PLOT_BEFORE_RE = /(?:цели(?:я|ят) с площ|вид територия|нтп )[^\d]{0,60}$/

/** Cadastral boilerplate that names the plot although the figure that follows
 *  may belong to a building on it. */
const PLOT_PHRASES_RE =
  /(?:адрес на поземлен[а-я]* имот|засягащ[а-я]* поземления имот|(?:находящ[а-я]*(?: се)?|разположен[а-я]*|построен[а-я]*) в (?:поземлен[а-я]* имот|упи))/g

function areaKind(description: string, area: number): 'building' | 'land' | null {
  const text = description.replace(/\u00a0/g, ' ')
  const kinds = new Set<'building' | 'land'>()
  for (const m of text.matchAll(NUMBER_RE)) {
    if (Math.abs(Number(`${m[1]!.replace(/ /g, '')}.${m[2] ?? 0}`) - area) >= 0.01) continue
    const before = text.slice(Math.max(0, m.index - 250), m.index).replace(/\s+/g, ' ').toLowerCase()
    if (!m[3] && !/(?:площ|квадратура|пространство)[^\d]{0,30}$/.test(before)) continue
    if (/застроен[а-я]* (?:и разгъната )?(?:площ|квадратура)[^\d]{0,30}$/.test(before)) {
      kinds.add('building')
      continue
    }
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 150).replace(/\s+/g, ' ').toLowerCase()
    if (PLOT_AFTER_RE.test(after) || PLOT_BEFORE_RE.test(before)) {
      kinds.add('land')
      continue
    }
    const context = before.replace(PLOT_PHRASES_RE, ' ')
    const building = Math.max(...BUILDING_WORDS.map((w) => context.lastIndexOf(w)))
    const land = Math.max(...LAND_WORDS.map((w) => context.lastIndexOf(w)))
    if (building >= 0 || land >= 0) kinds.add(building > land ? 'building' : 'land')
  }
  return kinds.size === 1 ? [...kinds][0]! : null
}

export function areasForCategory(input: {
  category: string | null
  area: number | null
  description: string | null
}): { living: number | null; land: number | null } {
  const none = { living: null, land: null }
  const category = input.category?.trim().toLowerCase()
  const { area } = input
  if (!category || area == null) return none

  if (LAND_CATEGORIES.includes(category)) return { living: null, land: area }
  if (UNIT_CATEGORY_RE.test(category)) {
    if (SMALL_UNIT_RE.test(category) && area > SMALL_UNIT_MAX_SQM) return none
    return { living: area, land: null }
  }
  const kind = input.description ? areaKind(input.description, area) : null
  if (kind === 'building') return { living: area, land: null }
  const isPlot = kind === 'land' || (kind == null && HOUSE_PLOT_RE.test(category) && area >= HOUSE_PLOT_MIN_SQM)
  return isPlot ? { living: null, land: area } : none
}
