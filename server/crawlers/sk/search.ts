import { load } from 'cheerio'

export interface SkRow {
  id: string
  type: string
  /** Auction day, YYYY-MM-DD. */
  date: string
}

export function parseSkSearch(html: string): SkRow[] {
  const $ = load(html)
  const table = $('table.search_results')
  if (table.length === 0) throw new Error('notar.sk: not a search page')
  return table.find('tbody tr').toArray().flatMap((tr) => {
    const cells = $(tr).children('td').toArray().map((td) => $(td).text().trim())
    const id = /actId=(\w+)/.exec($(tr).find('a').attr('href') ?? '')?.[1]
    const date = /(\d{2})\.(\d{2})\.(\d{4})/.exec(cells[5] ?? '')
    return id && date ? [{ id, type: cells[3] ?? '', date: `${date[3]}-${date[2]}-${date[1]}` }] : []
  })
}
