// Shortened pages of the Slovak commercial gazette with invented content.

export function issuePage(entries: ReadonlyArray<{ id: string; x: string; title?: string }>): string {
  return `<html><body><h1 id="ctl00_ObchodnyVestnikDetailControl_h">Obchodný vestník</h1>${entries.map(({ id, x, title = 'Dražobná vyhláška JUDr. Anna Vzorová (Ján Vzor)' }) =>
    `<div class="textInfo"><a href="/ObchodnyVestnik/Formular/FormularDetail.aspx?IdFormular=${id}">[${x}] ${title}</a></div>`).join('')}</body></html>`
}

export const issueIndexPage = (newest: number) =>
  `<a href="Detail.aspx?IdOVod=${newest - 1}">Detail</a><a href="Detail.aspx?IdOVod=${newest}">Detail</a>`

const table = (cells: readonly string[]) =>
  `<html><body><table><tr>${cells.map((c) => `<td><nobr>${c.replaceAll(' ', '&nbsp;')}</nobr></td><td></td>`).join('')}</tr></table></body></html>`

export interface NoticeOptions {
  date?: string
  caseNumber?: string
  building?: string | null
  share?: string
  extra?: readonly string[]
  realEstate?: boolean
}

export function announcementPage(opts: NoticeOptions = {}): string {
  const { date = '15. 2. 2027', caseNumber = '336EX 256/25', building = 'Rodinný dom', share = '1/1', extra = [], realEstate = true } = opts
  return table([
    'Typ dražobnej vyhlášky:', realEstate ? 'Nehnuteľné veci' : 'Hnuteľné veci',
    'Číslo exekučného konania:', caseNumber,
    'Dátum konania dražby:', date, 'Čas konania dražby:', '10:00',
    ...(realEstate ? [
      'Nehnuteľnosť', 'Kraj:', 'Banskobystrický kraj', 'Okres:', 'Okres Banská Bystrica', 'Obec:', 'Vzorová Ves',
      'Kataster:', 'Vzorov', 'Číslo listu vlastníctva:', '1499',
      'Parcela', 'Číslo parcely:', '2365/7', 'Výmera:', '132 m²', 'Druh:', 'Zastavaná plocha a nádvorie',
      'Číslo parcely:', '1935/1', 'Výmera:', '788 m²', 'Druh:', 'Záhrada',
    ] : []),
    ...(building ? ['Stavba', 'Druh stavby:', building] : []),
    ...extra,
    'Vlastník', 'Meno, priezvisko/ Názov:', 'Ján Vzor', 'Miesto TP/Sídlo:', 'Tajná 1', 'Podiel:', share,
    'Výška zábezpeky:', '40000 EUR',
    'Najnižšie podanie podľa § 142 ods. 2', 'Exekučného poriadku:', '81 200,50 EUR',
    'Všeobecná hodnota nehnuteľnosti určená', 'znaleckým posudkom:', '812000 EUR',
  ])
}

export const cancellationPage = (ref: string, caseNumber = '336EX 256/25', date = '15. 2. 2027') => table([
  'Dražobná vyhláška:', 'Zrušenie - upustenie od vykonania dražby', 'Číslo exekučného konania:', caseNumber,
  'Číslo zverejnenia v OV:', ref, 'Dátum konania dražby:', date,
])

export const changePage = (ref: string, change: string) => table([
  'Dražobná vyhláška:', 'Zmena', 'Číslo exekučného konania:', '336EX 256/25', 'Číslo zverejnenia v OV:', ref,
  'Dátum konania dražby:', '15. 2. 2027', 'Menené skutočnosti:', change,
])

export const fixPage = (ref: string, text: string) => table([
  'Dražobná vyhláška:', 'Oprava chýb v písaní', 'Číslo exekučného konania:', '336EX 256/25', 'Číslo zverejnenia v OV:', ref,
  'Dátum konania dražby:', '15. 2. 2027', 'Oprava v časti:', 'Termín', 'Pôvodný text:', 'termín dražby 15. 2. 2027', 'Správne znenie textu:', text,
])
