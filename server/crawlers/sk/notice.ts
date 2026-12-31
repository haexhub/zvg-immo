import { load } from 'cheerio'
import { SK_ORIGIN } from './constants'

export interface SkNotice {
  number: string
  type: string
  /** Wall-clock opening time, YYYY-MM-DDTHH:mm:ss. */
  opensAt: string
  subject: string
  /** Ids of the notices about the same auction. */
  related: string[]
  documents: { url: string; filename: string }[]
}

export function parseSkNotice(html: string): SkNotice {
  const $ = load(html)
  const value = (key: string) => $('span.key')
    .filter((_, el) => $(el).text().trim().startsWith(key))
    .first().next('span.value')
  const text = (key: string) => value(key).text().replace(/\s+/g, ' ').trim()

  const type = text('Registrovaný a uverejnený úkon')
  const opens = /(\d{2})\.(\d{2})\.(\d{4})\s+(\d{2}:\d{2}:\d{2})/.exec(text('Dátum a čas otvorenia dražby'))
  if (!type || !opens) throw new Error('notar.sk: not a notice page')

  return {
    number: text('Spisová značka NCRdr'),
    type,
    opensAt: `${opens[3]}-${opens[2]}-${opens[1]}T${opens[4]}`,
    subject: text('Druh predmetu dražby'),
    related: value('Súvisiace spisové značky').find('a').toArray()
      .flatMap((a) => /actId=(\w+)/.exec($(a).attr('href') ?? '')?.[1] ?? []),
    documents: value('Uverejnené listiny').find('a').toArray().map((a) => {
      const url = new URL($(a).attr('href') ?? '', SK_ORIGIN)
      return { url: url.href.replaceAll('+', '%20'), filename: url.searchParams.get('filename') ?? 'oznamenie.pdf' }
    }),
  }
}
