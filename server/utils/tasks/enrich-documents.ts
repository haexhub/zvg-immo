// Document archiving of one auction in an enrich run: download every candidate
// attachment and store its bytes (artifact_versions/artifact_version_items +
// artifact_blobs). Only the archived bytes matter here — reprocess.ts re-reads
// and parses them independently, so this step keeps no parsed text or pages.

import type { Auction } from '~/types/auction'
import { prepareLiveLlmDocuments } from '~/server/utils/extract/llm-documents-live'
import { archiveDocumentSet, type DocumentIdentity } from '~/server/utils/raw-archive'

export async function archiveEnrichDocuments(
  a: Auction,
  documentIdentity: DocumentIdentity,
  at: string,
  pushRunError: (category: string, message: string, identity?: { platform?: string; externalId?: string }) => void,
): Promise<void> {
  const preparedDocuments = await prepareLiveLlmDocuments(a.attachments, documentIdentity, at)
  if (!preparedDocuments.documentSetComplete) {
    if (a.attachments.length > 0) {
      const detail = preparedDocuments.errors?.length ? `: ${preparedDocuments.errors.join('; ')}` : ''
      pushRunError('document_archive_incomplete', `Dokumentarchiv ${a.platform}:${a.externalId} ist unvollständig${detail}`, a)
    }
    return
  }
  const archivedSet = await archiveDocumentSet(documentIdentity, preparedDocuments.documentSetItems, at)
  if (!archivedSet && a.attachments.length > 0) {
    pushRunError('document_manifest_write_failed', `Dokumentmanifest ${a.platform}:${a.externalId} konnte nicht gespeichert werden`, a)
  }
}
