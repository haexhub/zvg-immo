import { load } from 'cheerio'

/** "21.08.2026" → "2026-08-21" */
export function parseBaDate(raw: string): string | null {
  const m = raw.match(/(\d{2})\.(\d{2})\.(\d{4})/)
  if (!m) return null
  return `${m[3]}-${m[2]}-${m[1]}`
}

function parseBamNum(raw: string): number | null {
  let s = raw.trim().replace(/[.,]+$/, '')
  if (/^\d{1,3}(,\d{3})+\.\d{2}$/.test(s)) s = s.replace(/,/g, '')
  // European format "150.000,00" → comma is decimal, dots are thousands
  else if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.')
  // No comma: dots are thousands separators ("150.000")
  else s = s.replace(/\./g, '')
  const n = parseFloat(s)
  // Ignore implausibly small amounts (court fees etc.)
  return Number.isFinite(n) && n >= 1000 ? n : null
}

/** What makes an amount something else than the appraised value: the claim,
 *  a deposit, a fee, or the minimum price of a sale round. */
const NOT_A_VALUE = /v\.\s?s\.?\s?p|duga\b|jemstv|polog|pristojb|taks|potraživ|ispod|niž|najmanj|više od|najviše|ne (?:može|mogu)/iu

/** The appraised value in a court text. The native amount — conversion to EUR
 *  happens centrally via `deriveMarketValueEur`. Only amounts tied to a value
 *  statement count; several unrelated ones (one per parcel, no total) give null. */
export function parseBamPrice(text: string): { bam: number; text: string } | null {
  const flat = text.replace(/\s+/g, ' ')
  const values: { bam: number; lead: string }[] = []
  for (const m of flat.matchAll(/(?:iznos\p{L}*(?: od)?|vrijednosti? od|vrijednost:)\s*:?\s*(?:ukupno )?([\d.,]+)\s*KM/giu)) {
    const lead = flat.slice(Math.max(0, m.index - 600), m.index + m[0].length)
    // Only the words since the previous amount belong to this one.
    const near = flat.slice(Math.max(0, m.index - 70), m.index).split(/KM/i).pop()!
    const bam = parseBamNum(m[1]!)
    if (bam === null || !/vrijednost|procjen/iu.test(lead) || NOT_A_VALUE.test(near)) continue
    values.push({ bam, lead: lead.slice(0, -m[0].length).slice(-150) })
  }

  // Enforcement sells the debtor's share: its value beats the whole property's.
  const share = values.find((v) => /(?:suvlasničk\p{L}+ (?:dio|dijel\p{L}*|udi\p{L}+) izvršenika|udjela nekretnine izvršenika)/iu.test(v.lead.slice(-100)))
  const total = values.find((v) => /ukup(?:n|an)/iu.test(v.lead.slice(-100)))
  const distinct = [...new Set(values.map((v) => v.bam))]
  const bam = share?.bam ?? total?.bam ?? (distinct.length === 1 ? distinct[0] : undefined)

  if (bam === undefined) return null
  return {
    bam,
    text: `${bam.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} KM`,
  }
}

/** Try to find an address/location hint in body text */
export function extractLocation(text: string): string | null {
  const found = (s: string) => s.replace(/\s+/g, ' ').trim() + ', Bosnien-Herzegowina'

  // Cadastral municipality: "KO Sarajevo-Centar", "k.o. Ugljevik", "k.o . Čipuljić",
  // "katastarska općina Banjica". Name = 1-3 capitalized words; a leading "SP "/"SP_"
  // (stara premjera) is dropped. Lookbehind keeps "(BRČ)KO" from matching, and the
  // Brčko boilerplate "KO DISTRIKT BOSNE I HERCEGOVINE" is skipped — it is not a place.
  const koRe = /(?:katastarsk[ae] op[ćcš]tin[aeiu]|[Kk]\.\s?[Oo]\s?\.|(?<!\p{L})KO)\s+(?:SP[ _])?([A-ZČĆŠŽĐ][\p{L}]*(?:[ -][A-ZČĆŠŽĐ][\p{L}]*){0,2})/gu
  for (const m of text.matchAll(koRe)) {
    if (!/^DISTRIKT/i.test(m[1]!)) return found(m[1]!)
  }

  // Street address: "ul. Ferhadija 12" / "Ulica Maršala Tita"
  const ul = text.match(/[Uu]l(?:ica|\.)\.?\s+([A-ZČĆŠŽĐ][^\n,]{3,50})/u)
  if (ul) return found(ul[1]!)

  // Municipality/city: "općina/opština/grad [Name]" (no /i flag — the capture
  // must stay uppercase-anchored, otherwise it grabs lowercase non-places)
  const op = text.match(/(?:\b[Oo]p[cć]in[aeiu]|\b[Oo]p[sš]tin[aeiu]|\b[Gg]rad[aeu]?)\s+([A-ZČĆŠŽĐ][\p{L}]*(?:[ -][A-ZČĆŠŽĐ][\p{L}]*){0,2})/u)
  if (op) return found(op[1]!)

  // Postal code + place: "75300 Lukavac" (BiH postal codes are 7xxxx/8xxxx)
  const plz = text.match(/\b([78]\d{4})\s+([A-ZČĆŠŽĐ][\p{L}]+(?:[ -][A-ZČĆŠŽĐ][\p{L}]*){0,2})/u)
  if (plz) return found(`${plz[1]} ${plz[2]}`)

  // Debtor's place: "izvršenika Tomić Duška iz Kojčinovca"
  const iz = text.match(/izvr[sš]enik[au]?\s[\s\S]{0,80}?\biz\s+([A-ZČĆŠŽĐ][\p{L}]{2,25})/u)
  if (iz) return found(iz[1]!)

  // Court seat as last resort: "u Općinskom sudu u Lukavcu", "sud u Lukavcu"
  const sud = text.match(/[Ss]ud[au]?\s+[Uu]\s+([A-ZČĆŠŽĐ][\p{L}]{2,25}(?: Luci| Sarajevu)?)/u)
  if (sud) return found(sud[1]!)

  return null
}

/** Strip HTML tags (and the Word style blocks court staff paste in) and
 *  normalize whitespace, preserving line breaks */
export function stripHtml(html: string): string {
  const text = html
    .replace(/<(style|script|xml)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
  return load(text, null, false)
    .text()
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/\n +/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
