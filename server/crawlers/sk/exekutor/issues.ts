import { load } from 'cheerio'

export interface IssueEntry {
  /** Publication number, which corrections refer to. */
  x: string
  formularId: string
  correction: boolean
}

export function parseNewestIssue(html: string): number {
  const ids = [...html.matchAll(/IdOVod=(\d+)/g)].map((m) => Number(m[1]))
  if (!ids.length) throw new Error('Obchodný vestník: no issues listed')
  return Math.max(...ids)
}

/** Executor auction notices of one issue. Voluntary auctions are titled
 *  "Oznámenie o …" and come from the notarial register instead. */
export function parseIssue(html: string): IssueEntry[] {
  // A refusal page read as an issue would be remembered as one without auctions.
  if (!html.includes('ObchodnyVestnikDetailControl')) throw new Error('Obchodný vestník: not an issue page')
  const $ = load(html)
  return $('a[href*="FormularDetail.aspx?IdFormular="]').toArray().flatMap((a) => {
    const title = $(a).text().replace(/\s+/g, ' ').trim()
    const match = /^\[(\w+)\] Dražobná vyhláška( –)?/.exec(title)
    const formularId = /IdFormular=(\d+)/.exec($(a).attr('href') ?? '')?.[1]
    return match && formularId ? [{ x: match[1]!, formularId, correction: !!match[2] }] : []
  })
}
