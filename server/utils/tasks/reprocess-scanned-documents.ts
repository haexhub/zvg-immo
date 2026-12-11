// Scanned documents (no text layer) versus models that cannot read images:
// how the reprocess input is adapted. See llmProviderReadsImages.

import type { LlmInput } from '~/server/utils/extract/llm'
import type { ReprocessInput } from './reprocess-input'

/** Whether the document content itself exists only as images (scanned PDF
 *  pages, image attachments). Candidate photos are deliberately not counted:
 *  losing them only costs photo curation, not the document's facts. */
export function inputNeedsDocumentImages(input: Pick<LlmInput, 'pdfPageImages' | 'documentImages'> | null | undefined): boolean {
  return !!(input?.pdfPageImages?.length || input?.documentImages?.length)
}

/** The input for a model that cannot read images while the documents exist
 *  only as scans: the scan pages are dropped and the model is told so
 *  (LlmInput.documentsUnreadable), so the rest of the auction can still be
 *  extracted without the model reporting documents it never saw. Map-reduce
 *  groups with no text left are dropped; when none remain, the single call
 *  covers the auction. */
export function withoutDocumentImages(base: ReprocessInput): ReprocessInput {
  const groups = base.documentSummaryInputs
    ?.map((group) => ({ ...group, parts: { ...group.parts, pdfPageImages: null } }))
    .filter((group) => !!group.parts.pdfText?.trim())
  return {
    ...base,
    input: base.input && {
      ...base.input,
      pdfPageImages: null,
      documentImages: undefined,
      documentsUnreadable: true,
    },
    documentSummaryInputs: groups?.length ? groups : undefined,
  }
}
