# Reprocess lanes apart from enrich

Status: implemented (2027-01-01)

## Why

Enrich and reprocess shared one lane setting (at most 4). The operator wants to be
able to run the AI extraction of every country at the same time, while enrich must
stay small: each enrich lane holds a crawl result and several auctions with photos
and documents in memory and loads the portals.

## Decisions

- Reprocess has its own setting `reprocess_lanes` (1-40, empty = 2), above the
  number of countries. `enrich_lanes` keeps its range of 1-4 and now governs
  enrich only.
- The number of concurrent LLM calls stays one shared limit for all reprocess
  runs (`llm_concurrency`, served in order of arrival); its maximum rises from 8
  to 24. No per-country minimum: 20 and more parallel calls would hit provider
  rate limits.
- A run over all countries still runs alone.
- The per-run budget `llmMaxPerRun` still applies to each run, so more parallel
  runs can spend more in the same time.

## Operating note

The host has 7.4 GB RAM and the proxies start a process per request: raise the
concurrency step by step and watch memory.
