import type { Attachment, AttachmentKind, Auction } from '~/types/auction'
import { archiveDetailCapture } from '~/server/utils/fetch-archive'
import type { DocumentIdentity } from '~/server/utils/raw-archive'
import { SI_API_BASE, DETAIL_PATH, UA, LAND_PROPERTY_KINDS, LIVING_PROPERTY_KINDS, DWELLING_SUBJECT_TYPES } from './constants'
import { clean, parseSiPrice, parseSiRooms } from './text'

interface SiRelation {
  valueCode?: string
  valueContent: string
}

interface SiFile {
  fileId: string
  attachmentTypeRelation?: SiRelation | null
  sort?: number | null
  fileIdRelation: {
    safeName: string
    mimeType: string
    size: number | null
    urlQuery: string
    permissionRequired: string
  } | null
}

/** One property of the sale: a parcel or a part of a building. */
export interface SiSubject {
  propertyKindRelation?: SiRelation | null
  subjectTypeRelation?: SiRelation | null
  area: string | null
  roomsRelation?: SiRelation | null
  shareInTheBasicLegalPosition?: string | null
  subjectProperties?: string | null
}

export interface SiDetail {
  values: {
    root: { saleDescription?: string | null }
    subjects: SiSubject[]
    subjectFiles: (SiFile[] | null)[] | null
    files: SiFile[] | null
  }
}

const whole = (s: SiSubject) => {
  const m = s.shareInTheBasicLegalPosition?.match(/^(\d+)\/(\d+)$/)
  return !m || m[1] === m[2]
}

function sum(subjects: SiSubject[]): number | null {
  const areas = subjects.map((s) => parseSiPrice(s.area)).filter((a): a is number => a != null)
  return areas.length ? Math.round(areas.reduce((a, b) => a + b, 0) * 100) / 100 : null
}

export function siFacts(subjects: SiSubject[]) {
  // Parcels and building parts sold only in part (access roads, common land)
  // do not count towards the areas.
  const owned = subjects.filter(whole)
  const land = owned.filter((s) => LAND_PROPERTY_KINDS.includes(s.propertyKindRelation?.valueCode ?? ''))
  const dwellings = owned.filter(
    (s) =>
      LIVING_PROPERTY_KINDS.includes(s.propertyKindRelation?.valueCode ?? '') &&
      DWELLING_SUBJECT_TYPES.includes(s.subjectTypeRelation?.valueContent ?? ''),
  )
  return {
    landAreaSqm: sum(land),
    livingAreaSqm: sum(dwellings),
    rooms: dwellings.length === 1 ? parseSiRooms(dwellings[0]!.roomsRelation?.valueContent) : null,
  }
}

function documentKind(f: SiFile): AttachmentKind {
  const type = f.attachmentTypeRelation?.valueContent ?? ''
  if (/cenil|cenitv/i.test(type)) return 'appraisal'
  if (/razpis|odredba|vabilo|sklep/i.test(type)) return 'announcement'
  return 'other'
}

export function siFiles(detail: SiDetail): { photoUrls: string[]; attachments: Attachment[] } {
  const all = [...(detail.values.subjectFiles ?? []).flatMap((group) => group ?? []), ...(detail.values.files ?? [])]
  const photoUrls: string[] = []
  const attachments: Attachment[] = []
  // The same file is re-uploaded for every subject it belongs to.
  const seen = new Set<string>()
  for (const f of [...all].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0))) {
    const file = f.fileIdRelation
    if (!file || file.permissionRequired !== 'none') continue
    const key = `${file.safeName}:${file.size}`
    if (seen.has(key)) continue
    seen.add(key)
    const url = `${SI_API_BASE}/public/download${file.urlQuery}`
    if (file.mimeType.startsWith('image/')) {
      photoUrls.push(url)
      continue
    }
    attachments.push({
      kind: documentKind(f),
      label: f.attachmentTypeRelation?.valueContent ?? file.safeName,
      filename: file.safeName,
      sizeBytes: file.size,
      fileId: f.fileId,
      proxyUrl: url,
    })
  }
  return { photoUrls, attachments }
}

export async function enrichOne(auction: Auction): Promise<void> {
  const url = `${SI_API_BASE}${DETAIL_PATH}`
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'User-Agent': UA, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ id: auction.externalId }),
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) throw new Error(`sodnedrazbe.si detail: HTTP ${res.status}`)
  const body = await res.text()
  const detail = JSON.parse(body) as SiDetail
  if (!Array.isArray(detail.values?.subjects) || !detail.values.subjects.length) {
    throw new Error('sodnedrazbe.si detail: unexpected response shape')
  }
  await archiveDetailCapture(
    Buffer.from(body, 'utf8'),
    {
      platform: auction.platform,
      country: auction.country,
      region: auction.region,
      externalId: auction.externalId,
      caseNumber: auction.caseNumber,
      authority: auction.authority,
    } satisfies DocumentIdentity,
    auction.detailUrlUpstream ?? url,
    new Date().toISOString(),
  )

  const facts = siFacts(detail.values.subjects)
  auction.sourceLandAreaSqm = facts.landAreaSqm
  auction.sourceLivingAreaSqm = facts.livingAreaSqm
  auction.sourceRooms = facts.rooms

  const texts = [
    detail.values.root.saleDescription,
    ...detail.values.subjects.map((s) => s.subjectProperties),
  ]
    .map((t) =>
      (t ?? '')
        .split('\n')
        .map((line) => clean(line) ?? '')
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim(),
    )
    .filter(Boolean)
  if (texts.length) {
    // The list description ends with the floor / year / deposit line.
    const extras = auction.description?.split('\n').find((line) => /(?:Etage|Baujahr|Energieausweis|Kaution):/.test(line))
    auction.description = [...new Set(texts), extras].filter(Boolean).join('\n\n')
  }

  const { photoUrls, attachments } = siFiles(detail)
  auction.attachments = attachments
  if (photoUrls.length) {
    auction.photoUrls = photoUrls
    auction.photoCount = photoUrls.length
    auction.thumbnailUrl ??= photoUrls[0]!
  }
}
