export const EXEKUTOR_PLATFORM_ID = 'sk-exekutor'
export const OV_ORIGIN = 'https://obchodnyvestnik.justice.gov.sk'
export const OV_INDEX = `${OV_ORIGIN}/ObchodnyVestnik/Web/Zoznam.aspx`
export const issueUrl = (id: number) => `${OV_ORIGIN}/ObchodnyVestnik/Web/Detail.aspx?IdOVod=${id}`
/** The gazette's robots.txt disallows the notice pages; they are read all the
 *  same, by the operator's decision. */
export const noticeUrl = (id: string) => `${OV_ORIGIN}/ObchodnyVestnik/Formular/FormularDetailHtml.aspx?IdFormular=${id}`
/** One issue per working day. Auctions are announced up to four months ahead. */
export const ISSUE_WINDOW = 90
