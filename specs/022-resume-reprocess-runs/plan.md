# Plan

- `server/utils/pending-runs.ts`: der Speicher aus `enrich-resume.ts` als Fabrik
  `createPendingRunStore(key)`; `enrich-resume.ts` und das neue
  `reprocess-resume.ts` nutzen ihn.
- `ReprocessOptions.attemptedBefore` filtert in `findCandidates` und
  `findLockedCandidates`; `reprocess-resume.ts` zählt die bereits versuchten.
- `runReprocessTask` speichert manuelle Läufe; `resumeReprocessRuns` reiht sie ein;
  `reprocess-bootstrap` ruft es nach den Migrationen auf.
