// Shortened pages of notar.sk with invented content, in the register's own markup.

export interface NoticeOptions {
  number?: string
  type?: string
  opensAt?: string
  subject?: string
  related?: readonly string[]
  pdfs?: readonly string[]
}

const field = (key: string, value: string) =>
  `<p><span class="key">${key}</span><span class="value">${value}</span></p>`

export function skNoticePage(opts: NoticeOptions = {}): string {
  const { number = '1417/2026', type = 'Oznámenie o dražbe', opensAt = '30.12.2026 11:00:00', subject = 'Nehnuteľná vec', related = [], pdfs = ['Oznamenie o drazbe.pdf'] } = opts
  return `<html><body><div class="listing">
${field('Spisová značka NCRdr: ', number)}
${field('Registrovaný a uverejnený úkon v NCRdr:', type)}
${field('Dátum a čas otvorenia dražby:', opensAt)}
${field('Druh predmetu dražby:', subject)}
${field('Súvisiace spisové značky:', related.map((id) => `<a href="/drazba?actId=${id}">1/2026</a>, `).join(''))}
${field('Uverejnené listiny:', pdfs.map((name) => `<a href="/listina/?actId=aa11&documentId=d1&filename=${name}">${type}</a>`).join(''))}
</div></body></html>`
}

export function skSearchPage(rows: ReadonlyArray<{ id: string; type?: string; date?: string }>): string {
  const cells = rows.map((r) => `<tr><td><a href="drazba?actId=${r.id}">1/2026</a></td><td>Dražobná s. r. o.</td><td>Banka</td><td>${r.type ?? 'Oznámenie o dražbe'}</td><td></td><td>${r.date ?? '30.12.2026'}</td></tr>`)
  return `<table class="search_results"><thead><tr><th>Spisová zn.</th></tr></thead><tbody>${cells.join('')}
<tr><td>začiatok 1 2 3 nasledujúca koniec</td></tr></tbody></table>`
}

export const SK_LIMIT_PAGE = '<html><body><p>Prekročili ste povolený počet vyhľadávaní za minútu.</p></body></html>'
