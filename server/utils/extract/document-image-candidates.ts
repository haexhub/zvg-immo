// Which attachments the document photo step can mine, and in which order.

import type { Attachment } from '~/types/auction'

const DOCUMENT_KIND_PRIORITY = ['appraisal', 'brochure', 'announcement', 'photo', 'other'] as const
const DOCUMENT_FORMAT_PRIORITY = ['pdf', 'docx', 'html'] as const

type DocumentImageFormat = 'pdf' | 'docx' | 'html'

export function documentImageFormat(att: Attachment): DocumentImageFormat | null {
  const haystack = `${att.filename} ${att.proxyUrl} ${att.fileId}`.toLowerCase()
  if (/\.(?:pdf)(?:[\s?#]|$)/.test(haystack) || /(?:^|[/.?=&_-])pdf(?:[\s?#&._=-]|$)/.test(haystack)) return 'pdf'
  if (/\.(?:docx)(?:[\s?#]|$)/.test(haystack) || /(?:^|[/.?=&_-])docx(?:[\s?#&._=-]|$)/.test(haystack)) return 'docx'
  if (/\.(?:html?|xhtml)(?:[\s?#]|$)/.test(haystack)) return 'html'
  return null
}

export function pickDocumentImageCandidates(attachments: readonly Attachment[]): Attachment[] {
  const seen = new Set<string>()
  const out: Attachment[] = []
  for (const format of DOCUMENT_FORMAT_PRIORITY) {
    for (const kind of DOCUMENT_KIND_PRIORITY) {
      for (const att of attachments) {
        if (att.excludeFromDocumentMining || att.kind !== kind || documentImageFormat(att) !== format || seen.has(att.proxyUrl)) continue
        seen.add(att.proxyUrl)
        out.push(att)
      }
    }
  }
  return out
}
