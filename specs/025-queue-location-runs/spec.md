# Location runs queue instead of superseding each other

Status: implemented (2027-01-01)

## Why

Only one external-enrichment (location data) run is active at a time, and every
new manual run aborted all earlier ones. Starting the OSM assignment for a second
country silently dropped the first, and also dropped waiting location follow-ups
of a country's enrich.

## Decisions

- Every external-enrichment run waits for the runs ahead of it: the OSM button of
  a country, the full run under `/settings/runs` and the enrich follow-ups.
- Still only one run at a time. It does not use an enrich or reprocess lane.
- The 15-minute cron batch keeps skipping while a run is active or waiting.
- The single-auction re-enrichment after moved coordinates is unchanged (it has
  its own lock per auction).

## Consequences

- A newer run can no longer be used to stop a running one. A run is bounded
  (40 auctions for the OSM assignment, at most 1000 under `/settings/runs`).
- Waiting manual runs are held in memory only: a restart drops them. Enrich
  follow-ups stay stored and are resumed as before.
- Clicking the same country twice processes a second batch after the first.
