// Bulgarian titles name the object first, optionally after a share
// ("1/2 ид.ч. от …") or an e-auction preamble. Anchored there so that the
// same words later in an announcement never classify it.
const PREFIX_RE =
  /^[^а-яa-z0-9]*(?:електронен публичен търг (?:на|за) )?(?:\d[^а-я]{0,30}?(?:\/[^/]*\/\s*)?(?:ид[а-я]*\.?\s?(?:ч\.|част[а-я]*)|\.ч\.)\s*от\s+)?/

const TITLE_RULES: ReadonlyArray<readonly [string, RegExp]> = [
  ['eigentumswohnung', /^(?:(?:едно|дву|три|четири|много)стаен|апартамент|ателие|мезонет|студио|етаж от къща)/],
  ['einfamilienhaus', /^(?:къща|вила|парцел с (?:къща|постройка))/],
  ['land-forst', /^(?:земеделск[аи] (?:земя|имот)|нива)/],
  ['unbebaut', /^(?:урегулиран поземлен имот|парцел)(?![\s\S]*(?:сград|построй|къща))/],
  ['garage-stellplatz', /^(?:гараж|паркомясто)/],
  ['gewerbe', /^(?:магазин|офис|склад|търговски имот|производствен имот|заведение|хотел|фабрика|бензиностанция)/],
]

export function classifyBulgarianTitle(title: string): string | null {
  const object = title.toLowerCase().replace(PREFIX_RE, '')
  return TITLE_RULES.find(([, re]) => re.test(object))?.[0] ?? null
}
