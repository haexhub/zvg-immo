## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:
- For codebase questions, first run `graphify query "<question>"` when graphify-out/graph.json exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).

## Settings-Seite (Admin-UI)

Jeder Bereich hat eine eigene Seite unter `pages/settings/`; Navigation und Reihenfolge stehen in `lib/settings-nav.ts`. `layouts/settings.vue` prüft die Sitzung (`/api/settings/{login,logout,session}`) und rendert ohne Sitzung das Login-Formular statt der Seite, daher lädt keine Card vor dem Login und die aufgerufene Adresse bleibt erhalten. Neue Bereiche: Seite mit `definePageMeta({ layout: 'settings' })` anlegen und in `lib/settings-nav.ts` eintragen.

| Seite | Inhalt |
|---|---|
| `/settings` | SettingsProblemList (Problemliste, `lib/settings-problems.ts`; nicht ladbare Quellen werden genannt; pausierte Portale aus GET `/api/settings/host-pauses`, häufigster Grund je Land aus GET `/api/settings/status-error-reasons`, `server/utils/status-error-reasons.ts`, fehlt ohne Hinweis), SettingsAutomationCard (Automatik-Schalter, KI-Not-Aus), Gesamtstand |
| `/settings/countries` | Ländertabelle mit Aktiv-Schalter und Filter „Nur Länder mit Fehlern“ |
| `/settings/countries/[country]` | Schritte, Zustände, Auktionen, Aktionen, Verlauf; Auswahl in `?stage=&lang=&status=` (`lib/settings-status.ts`) |
| `/settings/runs` | SettingsRunsCard (alle verfolgten Läufe, Liste in `lib/settings-runs.ts`; neue Tasks dort eintragen), SettingsEnrichLanesCard (parallele Länderläufe für Enrich und Reprocess), SettingsReprocessCard, SettingsLlmBatchCard |
| `/settings/ai` | `?view=usage` SettingsLlmAssignmentsCard, `access` SettingsLlmProfilesCard, `limits` SettingsLlmBudgetCard und SettingsLlmConfigCard |
| `/settings/dashboard` | SettingsDashboardServer (Kacheln, Belegung der Platte, Verlauf) und SettingsDashboardProcessing aus GET `/api/settings/dashboard/{server,processing}`; Größen und Verlauf kommen aus der stündlichen Messung (Task `ops-sample`, Tabelle `ops_samples`), Schwellen aus `lib/ops-thresholds.ts` und erscheinen auch in der Problemliste (`specs/023-ops-dashboard/`) |
| `/settings/ai-costs`, `/location-data`, `/search`, `/lawyers`, `/messages`, `/archive`, `/system` | je die passenden Cards aus der Tabelle unten |

"detached" = POST antwortet sofort mit `{started:true}`, der eigentliche Task läuft im Hintergrund weiter (Reverse-Proxy-Timeout umgehen); Fortschritt kommt über GET-Status bzw. `useSettingsTaskOverview`/`usePollWhileActive`.
Der geplante Reprocess-Lauf (Cron/Boot, ohne Scope-Optionen) versucht vor seinem Vollpass zusätzlich bis zu `extractLlm.lockedRetryPerRun` gesperrte Auktionen erneut (Default 10, `NUXT_EXTRACT_LLM_LOCKED_RETRY_PER_RUN`, 0 = aus; `reprocess-locked-slice.ts`) — ohne das erreicht das gleichmäßig auf Plattformen verteilte `maxPerRun`-Budget gesperrte Auktionen nur zufällig. Dabei gilt ein exponentieller Backoff (24 h × 2^(Fehler − 3), max. 14 Tage, `llmFailureRetryCooldownHours` in `lib/llm-limits.ts`); nur manuelle Retries ignorieren ihn. Als Fehlschlag zählt nur eine auktionsbezogene LLM-Antwort. Provider-Fehler zählen nie; bei 5xx, 408 oder fehlender Antwort wartet der Lauf, bis der Provider wieder antwortet (höchstens dreimal je Lauf), 401/402/403 stoppen ihn sofort; eine leere LLM-Eingabe ist kein Aufruf.
Manuelle Reprocess-/Enrich-/External-Enrichment-Trigger rufen `runReprocessTask`/`runEnrichTask`/`runExternalEnrichmentTask` direkt auf, nie Nitros `runTask` (das verwirft bei laufendem Task die Payload). Enrich- und Reprocess-Läufe für verschiedene Länder laufen gleichzeitig, je Task höchstens so viele wie unter `/settings/runs` eingestellt (Enrich 1–4, leer = `NUXT_ENRICH_LANES`, sonst 2; Reprocess getrennt davon 1–40, leer = 2), die übrigen warten; ein Lauf über alle Länder läuft allein (`server/utils/scoped-queue.ts`, gemeinsamer Status in `shared-run-status.ts`). Ein neuerer Reprocess-Lauf bricht die Läufe ab, die ein Land mit ihm teilen (außer den Folgeläufen eines Länder-Enrichs, die sich einreihen); parallele Reprocess-Läufe teilen sich `llmConcurrency`, das Budget `llmMaxPerRun` gilt je Lauf. Unter External-Enrichment-Läufen läuft immer nur einer; weitere reihen sich ein, ohne den laufenden abzubrechen (`specs/025-queue-location-runs/`). Manuelle Enrich-Läufe brechen nie ab (ein Abbruch kostete Crawl und Finalize-Persistenz). Ein Cron-/Boot-Lauf reiht sich hinter manuellen Läufen ein und überspringt nur, solange schon ein Cron-/Boot-Lauf läuft oder wartet. Jeder Enrich-Lauf, auch ein manueller, steht bis zu seinem Ende in `app_settings` (`enrich_pending_runs`, `server/utils/enrich-resume.ts`); nach einem Neustart reiht die App alle offenen Läufe wieder ein. Ein neuer Cron-/Boot-Lauf ersetzt dabei den alten Eintrag, und bei abgeschalteter Automatik werden Cron-/Boot-Läufe verworfen. Die Folgeläufe eines Länder-Enrichs (`enrich-follow-ups.ts`) stehen ebenfalls dort, bis sie enden. Die Wartezeit wächst, solange Neustarts keinen Fortschritt bringen (1–10 Minuten); nach 20 solchen Starts ohne 50 gespeicherte Auktionen oder einen beendeten Lauf werden die Läufe aufgegeben (Absturzschleife). Ein erzwungener oder gezielter Lauf erzwingt nach dem Neustart nicht erneut, was er schon gespeichert hatte. `detailFetchedAt` wird erst nach den Details geschrieben, im Worker wie im Abschlussschritt (`enrich-persistence.ts`).
Reprocess-Läufe (manuell, Cron, Boot) werden ebenso fortgesetzt (`reprocess_pending_runs`, `server/utils/tasks/reprocess-resume.ts`; gemeinsamer Speicher `server/utils/pending-runs.ts`; `specs/022-resume-reprocess-runs/`); Extraktions-Folgeläufe bleiben samt Fortschritt in `enrich_pending_runs`. Anders als Enrich setzt Reprocess nach dem ersten Neustart ohne Wartezeit fort, danach nach 1–10 Minuten, und als Fortschritt zählen 50 dem LLM vorgelegte Auktionen. Ein fortgesetzter Lauf behält seine Optionen, auch Force, überspringt seit seinem ersten Start versuchte Auktionen und zieht sie von Limit und Budget ab. Ein neuer manueller Lauf entfernt die gespeicherten Läufe und Extraktions-Folgeläufe, die ein Land mit ihm teilen, also auch gespeicherte Läufe über alle Länder.

| Card | Routen | Modus |
|---|---|---|
| Länderseiten (`composables/settings/useCountryStatus.ts`, `useCountryStatusActions.ts`) | GET `/api/settings/{crawl-status,llm-status,translation-status-by-language,osm-import,status-snapshots}`, GET `/api/settings/{crawl,llm,translation,osm}-status/[country]`, POST `/api/settings/countries/[code]/{enrich,enrich-backlog,enrich-retry-failed,reprocess-backlog,reprocess-retry-failed,reprocess-force,translation-retry-open,translation-retry-failed}`, POST `/api/settings/auction/[platform]/[id]/{enrich,reprocess,translation}-retry`, POST `/api/settings/osm-enrichment/[country]`, POST `/api/settings/osm-import/[country]` | alle POSTs detached (Enrich verkettet Reprocess/External-Enrichment nach dem Crawl); `osm-import` merkt die Anforderung pro Land nur vor, importiert wird vom täglichen Host-Job (nicht in dieser App). Der Job lädt von selbst alle eingeschalteten Länder (plus `ch`) und erneuert Daten älter als 90 Tage, eines je Lauf; Pfade und Budgets kommen aus `server/utils/osm-import-catalog.ts` (ein neues Land braucht dort einen Eintrag, `specs/021-osm-import-refresh`) |
| SettingsAutomationCard, SettingsLlmBudgetCard, SettingsEnrichLanesCard (`useAutomationSettings.ts`) | GET/PUT `/api/settings/automation` | sync; die Cards teilen den Endpunkt und lesen vor dem Schreiben frisch; neben den zwei Schaltern das Budget `llmMaxPerRun` (LLM-Aufrufe je Reprocess-Lauf, 1–1000, `null` = Env-Default `NUXT_EXTRACT_LLM_MAX_PER_RUN`) und `llmConcurrency` (parallel bearbeitete Kandidaten, 1–24, `null` = Env-Default `NUXT_EXTRACT_LLM_CONCURRENCY`, sonst 1); beide wirken ab dem nächsten Lauf, aufgelöst in `reprocess-budget.ts`. Der Reprocess-Lauf verteilt Kandidaten über `runPool` auf diese Spuren; das Budget wird dabei per Reservierung gehalten (`llmReserved` in `reprocess-run.ts`) |
| Aktiv-Schalter der Ländertabelle (`useCountrySources.ts`) | GET/PUT `/api/settings/countries` | sync |
| SettingsOperationsCard | GET `/api/settings/operations` | sync |
| SettingsGeoMetricsCard | GET/POST `/api/settings/geo-metrics` | detached, **nur ganz Europa** (kein Pro-Land-Scoping) |
| SettingsExternalDataCard (Liste), SettingsExternalDataPanel | GET `/api/settings/external-data/{sources,coverage}`, PUT `.../sources/[id]`, POST `.../{eu-flood-risk,copernicus-effis,eurostat-tourism-nuts,fr-dvf}-cache` | die Lagebewertung (POST `.../enrichment`, detached) startet nur unter `/settings/runs`; die Cache-Importe `eu-flood-risk-cache`, `copernicus-effis-cache` und `eurostat-tourism-nuts-cache` laufen detached mit Status über `/api/settings/llm-batch-jobs`, nur `fr-dvf-cache` ist sync/awaited |
| SettingsReprocessCard | POST `/api/settings/reprocess` | detached, Ergebnis über `reprocessStatus`; `retryFailed: true` versucht nur gesperrte Auktionen (`llm_failures >= MAX_LLM_FAILURES`, ohne erfolgreiche Extraktion) erneut — begrenzt durch `limit`, älteste Versuche zuerst (SQL-seitig in `reprocess-locked-candidates.ts`), nie `force` |
| KI-Not-Aus in SettingsAutomationCard und SettingsProblemList (`useLlmStop.ts`) | GET/PUT `/api/settings/llm-kill-switch` | sync, wirkt sofort ohne Redeploy; blockt extraction/translation/admin-trial-run, indem die geteilten Config-Resolver (`readExtractionLlmConfigChain`, `resolveActiveLlmConfigChain`, `resolveLlmConfigForProfile`) auf "nicht konfiguriert" zurückfallen und `auction-admin-trial.ts` den Schalter direkt prüft — bereits eingereichte Batch-Jobs werden weiter abgerufen |
| SettingsLlmConfigCard | GET/PUT `/api/settings/llm-config` | sync |
| SettingsLlmProfilesCard (Liste), SettingsLlmProfilePanel | GET/PUT `/api/settings/llm-profiles`, DELETE `.../llm-profiles/[id]`, POST `/api/settings/llm-provider/models` | sync; PUT ersetzt die ganze Liste, das Panel ändert genau einen Zugang. Ein weggelassener `apiKey` heißt „behalten“, gilt aber nur für denselben Anbieter und Host (`keepsStoredKey` in `lib/llm-profile-form.ts`) |
| SettingsLlmAssignmentsCard | GET `/api/settings/llm-profiles`, PUT `/api/settings/llm-assignments` | sync |
| SettingsLlmBatchCard | GET `/api/settings/llm-batch-jobs` (geteiltes Status-Overview für Reprocess/Enrich/External-Enrichment/Offload; Task-Status 4 s gecacht, der Backlog-Vollscan 60 s) | sync |
| SettingsLlmCostCard | GET `/api/settings/llm-costs` (aggregiert `llm_usage_events`) | sync |
| SettingsLawyersCard (Liste), SettingsLawyerPanel | GET/POST/PUT/DELETE `/api/settings/lawyers[/id]` | sync |
| SettingsOutboundDeliveriesCard | GET `/api/settings/outbound-deliveries` | sync |
| SettingsDisplayCard | GET/PUT `/api/settings/display` | sync |
| ArchiveBrowser | GET `/api/settings/archive/{countries,regions,cases,documents}`, GET `.../archive/download/[id]`, DELETE `.../archive/countries/[code]` | sync |
| SettingsClaudeFlow (in SettingsLlmProfilePanel bei Anbieter Claude, auch vor dem Anlegen des Zugangs) | `/api/settings/claude/{status,login,code,reset,logout}` | sync, self-polling via `usePollWhileActive` solange ein Login-Flow aktiv ist |
| SettingsAbacusFlow (in SettingsLlmProfilePanel bei Anbieter Abacus, auch vor dem Anlegen; zeigt ohne Proxy-URL oder Setup-Token einen neutralen, nicht eingerichteten Status) | GET `/api/settings/abacus/status`, POST `/api/settings/abacus/{login,reset,logout}` (→ `/setup/*` des Sidecars `haex-abacus-proxy`, `server/utils/abacus-proxy.ts`) | sync, self-polling solange der Device-Code-Login wartet; kein Code-Einfügen: E-Mail eingeben, URL + Code im Browser bestätigen |

Provider `abacus-proxy` (Abo statt API-Key): der Sidecar `haex-abacus-proxy` (eigenes Repo, Compose-Service, Volume `abacus-creds`) startet pro Anfrage `abacusai -p` mit `CODELLM_DEVICE_CODE` und spricht OpenAI-Chat-Completions (`NUXT_ABACUS_PROXY_URL`, `NUXT_ABACUS_PROXY_SETUP_TOKEN`; Profil-Base-URL `http://haex-abacus-proxy:8080/v1`, Modell-IDs der CLI wie `ROUTE_LLM_LOW`). Nur sync, **keine Bilder** (Foto-/Scan-Teile werden verworfen), jede Anfrage verbraucht Plan-Credits.

Außerhalb der Settings-Seite nutzt `pages/admin/auktion/[platform]/[id].vue` die Routen unter `/api/settings/auction/[platform]/[id]/` (technical, versions, reprocess). Ohne UI-Aufrufer, nur per API: POST `/api/settings/countries/[code]/rebuild` (sync).

Geteilte Composables: `useSettingsError` (401 → Session-Expiry), `useSettingsAction` (pending/error/run-Boilerplate), `useSettingsTaskOverview` (llm-batch-jobs, gebündeltes Polling), `usePollWhileActive` (generisches Intervall-Polling mit Abbruchbedingung), `useLlmProfileOptions` (geteilte Profil-Liste zwischen LlmProfiles/LlmAssignments), `useEditForm` (Eingaben eines `SettingsEditPanel` samt „ungespeichert“).

## Ausgehende Nachrichten

`outbound_deliveries` ist die langlebige, private Mail-Outbox. `outbound-delivery`
läuft alle fünf Minuten und beim Boot, claimed Zeilen mit `FOR UPDATE SKIP LOCKED`
und liefert mindestens einmal (kein Exactly-once-Versprechen). Erfolgreiche Alerts
werden erst danach in `notified_matches` bestätigt; fehlgeschlagene Zustellungen
werden exponentiell verzögert und nach sechs Versuchen terminal `failed`.
Alerts, deren Subscription inzwischen gelöscht oder deaktiviert ist, werden ohne
Versand terminal `failed` (`subscription_inactive`).
Fehlt `NUXT_SMTP_URL`, ist der Versand nur im Dev ein No-op; in Produktion
scheitert jede Zustellung mit `smtp_not_configured`.
`/api/settings/outbound-deliveries` zeigt nur sekretfreie Zähler/Fehlerklassen.

Anwaltsanfragen verlangen einen browsergenerierten `Idempotency-Key` (UUID),
werden zusammen mit genau einer Outbox-Zeile transaktional gespeichert und sind
auf 4.000 Zeichen sowie fünf Anfragen je Nutzer/Anwalt/Stunde begrenzt. Mail-Links
kommen ausschließlich von `NUXT_APP_ORIGIN` (`runtimeConfig.appOrigin`), nie vom
Request-Host.

## Search-Filter-Vertrag

`lib/auction-search-filter-contract.ts` besitzt die persistierten Such-URL-
und Saved-Search-Felder, Defaults, Parsing, Serialisierung und aktive
Filterzählung. UI-`region`-Keys (`de:sn`) bleiben dabei bewusst getrennt von
den für die SQL-Suche aufgelösten `regionNames`. Neue Filter zuerst dort
definieren und mit Round-trip-Tests absichern.

Alerts teilen die in-memory-Auswertung für alle verfügbaren Crawl-Felder;
`nearLat`/`nearLng`/`nearRadius` werden per Distanz gegen Quell- bzw. gecachte
Geocodes geprüft (cache-only, Treffer also ggf. erst nach dem Geocode-Task).
Umgebungskriterien
mit vorausberechneten Geo-/OSM-Metriken (`nearSea`, `nearLake`, `nearRiver`,
`nearMountain`, `nearAirport`, `nearSki`, `urbanRural`) sowie Kriterien aus
Extraktion/LLM-Analyse bzw. Detailseite (`landMin`/`landMax`, `livMin`/`livMax`,
`yearBuilt*`, `renovationYear*`, `condition`, `features`, `photos`,
`llmOnly=1`) sind für frische Crawl-Batches nicht korrekt evaluierbar und
werden beim Speichern bzw.
Aktivieren eines Alerts mit 400 abgelehnt. Alte betroffene Subscriptions werden
beim Matching übersprungen und protokolliert, nie stillschweigend gelockert.

## Admin-MCP-Server

`tools/admin-mcp/` enthält einen lokalen MCP-Server (Python, stdio), über den
Claude Code Probeläufe und Admin-Status ohne Passwort im Kontext nutzen kann.
Er ruft ausschließlich die bestehende `/api/settings/*`-API auf; neue
Admin-Funktionen werden dort erst als eigenes, kuratiertes Tool aufgenommen.
Einrichtung und Tool-Liste: `tools/admin-mcp/README.md`.

## Extraktionsregeln: provider-neutral vs. providerspezifisch

`extractByRules` (`server/utils/extract/rules.ts`, `sizes.ts`) sieht nur Titel und Beschreibung und kennt keinen Provider; seine Muster sind sprachbezogen und gelten für jeden Provider mit Text in dieser Sprache. Was nur ein Provider liefert (feste Seitenstruktur wie die ZVG-Grundbuchzeile `Flurstück …; 1220 m²`), gehört in dessen Crawler und wird als `source*`-Feld (`sourceLandAreaSqm`, …) gesetzt; `buildReprocessFields` zieht diese Werte den Textregeln vor. Wirkt für bestehende Auktionen erst nach dem nächsten Crawl/Enrich.

## Parser-Änderungen an bestehenden Auktionen

Liest ein Detail-Parser (`enrichOne`) mehr als bisher, bekommt die Plattform in `server/utils/tasks/detail-parser-epochs.ts` den Zeitpunkt des Ausrollens (UTC): Enrich ruft ältere Details dann genau einmal neu ab. Liegt der Wert zu früh, bleiben Details, die die alte Version danach noch geholt hat, unvollständig; liegt er in der Zukunft, wiederholt bis dahin jeder Lauf den Abruf. Verzögert sich der Merge, den Wert nachziehen. `PHOTO_PIPELINE_VERSION` (`enrich-work-selection.ts`) baut entsprechend alle Fotosätze einmal neu auf. Nennt die Liste denselben Wert gröber als die Detailseite, gehört das Feld in `keepDetailFacts` (`auction-merge.ts`), sonst überschreibt ihn der nächste Listen-Crawl. Nach dem Abruf füllt `refreshExtractionSizes` fehlende Flächen, Zimmer und Baujahre. Vorhandene Werte ersetzt es nur, wenn sie aus einem inzwischen geänderten `source*`-Feld stammen.

Fotos, die eine Quelle als `data:`-URL einbettet (`pl-komornik`), dienen nur der Foto-Pipeline und dürfen nicht in Datenbank oder Roharchiv landen (`lib/inline-photos.ts`).

`certs/missing-intermediates.pem` (`NODE_EXTRA_CA_CERTS` im Dockerfile) ergänzt Zertifikate, die `e-arveres.mnv.hu` und `e-leiloes.pt` nicht mitsenden. Lokal ohne diese Variable scheitern Abrufe von `hu-mnv` und `pt-eleiloes`.

## Island: Objektdaten aus dem HMS-Kaufregister

Der Feed von island.is nennt weder Preis noch Fläche oder Fotos. `is-syslumenn` streamt deshalb bei jedem Crawl die Kaufpreisdatei von HMS (`server/crawlers/is/register.ts`, ~50 MB, `lotId` = `FASTNUM`, nur schon einmal verkaufte Objekte) und ergänzt Objektart, Fläche, Baujahr und den amtlichen Immobilienwert (fasteignamat). Er ist der Preis der Auktion (ISK, EZB-Kurs) und heißt in der Oberfläche „Amtlicher Wert“ (`lib/official-value.ts`); bei Anteilen und veralteten Zeilen bleibt der Preis leer. Die LLM-Extraktion setzt dort nie einen Marktwert. `marketValue: null` heißt „Preis verworfen“ und löscht den gespeicherten; fehlt das Feld (Register nicht geladen), bleibt er. Auch die öffentliche Daten-API liefert diesen amtlichen Wert als `marketValueEur`. Ist die Datei nicht ladbar, läuft der Crawl ohne diese Angaben weiter.

## Marktwert bei Startpreis-Plattformen

`agi`, `bg-bcpea`, `bg-zapori`, `dga-ag`, `ee-oksjonikeskus`, `fi-huutokaupat`, `fr-avoventes`, `fr-licitor`, `gr-eauction24`, `lt-eaukcionai` und `sk-notar` (`LIST_PRICE_ONLY_PLATFORMS`) veröffentlichen nur den Startpreis (`sk-notar` nur im gescannten PDF, gelesen von `enrichOne`): der Crawler setzt `startingBid`, nie einen Marktwert. Der Marktwert kommt allein aus dem Gutachten (LLM, `list-price-market-value.ts`); ohne Verkehrswert bleibt er leer. `ro-repes` verkauft auch in RON und sein Gutachtenwert darf dem Startpreis entsprechen; es steht deshalb nicht in der Liste, sondern in `LOCAL_CURRENCY_PLATFORMS` (Wert in Angebotswährung, Euro beim Speichern). Ältere Zeilen mit Startpreis als Marktwert werden beim Lesen bereinigt; die direkten SQL-Lesepfade (Suche, Liste der Daten-API) zeigen sie korrekt erst nach dem nächsten Crawl.

## Gescannte Gutachten (kein Textlayer)

Ein PDF mit weniger als 200 Zeichen Text gilt als Scan (`SCANNED_PDF_TEXT_THRESHOLD`, `pdf-documents.ts`). Ein Provider, der Bilder verwirft (`abacus-proxy`, `llmProviderReadsImages` in `server/utils/llm-provider-capabilities.ts`), bekommt Scans als OCR-Text: `pdf-ocr.ts` rendert die ersten 20 Seiten mit `pdftoppm` und liest sie mit `tesseract` (Sprache je Land, Packs im Dockerfile, Cache nach Inhalts-Hash in `.cache_zvg/ocr`, ein Lauf zugleich). Jede Seite wird vorher per Tesseract-OSD (`osd`-Datenpaket im Dockerfile) auf Kopf-/Seitenlage geprüft und aufgerichtet (`pgm-rotate.ts`, ohne Bildbibliothek): ein um 180° gedrehter Scan lieferte sonst langen, aber unlesbaren OCR-Buchstabensalat statt keines Textes (bcpea/94086). Ein Textlayer, in dem Buchstaben zu `~`/U+FFFD wurden (≥ 20 % der sichtbaren Zeichen, `isBrokenTextLayer`; bcpea/95011, Ghostscript-Scan mit kaputter Unicode-Zuordnung), zählt als nicht vorhanden und geht denselben Weg wie ein Scan. Fehlt tesseract oder liefert die OCR nichts, läuft die Extraktion aus Titel/Beschreibung weiter und sagt dem Modell, dass das Dokument nicht übergeben wurde (`LlmInput.documentsUnreadable`, `reprocess-scanned-documents.ts`). Bildfähige Modelle weiter hinten in der Kette werden bevorzugt und lesen die Seitenbilder selbst. Solche Auktionen gelten danach als geparst; nach einer OCR-/Provider-Änderung braucht es einen Force-Reprocess.

## Datensätze laden (Speicher)

Nie die ganze Auktionstabelle in den Speicher holen: ein Voll-Load von ~54.000 Auktionen kostet ~330–530 MB Spitze und hält 220–350 MB, drei gleichzeitige ~1,5 GB — auf dem Host ohne Reserve führte das zu OOM-Kills der App. In `server/utils/auction-record.ts`: `iterateAuctionRecords` (gestreamt, feste Blockgröße) für reine Auswertungen/Zähler, `readAuctionRecordsByKeys` für eine bekannte Schlüsselliste, `createCandidateRecordLoader` für Läufe, die eine Kandidatenliste der Reihe nach abarbeiten (Reprocess). `readAuctionRecords`/`readAuctionRecordMap` materialisieren alles und laufen deshalb seriell durch ein Gate; kein Task nutzt sie mehr. Enrich liest zu Laufbeginn nur schlanke `StoredAuctionSummary` (Extraktion vorhanden, Fotozahl, gespeicherter Marktwert; gestreamt über `readStoredAuctionSummaries`) und je Auktion den vollen Record neu.

## Speicher-Diagnose

Die App loggt `[memory] … rss= heapUsed= heapTotal= external= arrayBuffers= running=…` beim Start/Ende jedes getrackten Tasks (`recordTaskRunStart/End`), bei RSS-Sprüngen ab 64 MB und als 10-Minuten-Heartbeat (`server/utils/memory-diagnostics.ts`, abschaltbar mit `ZVG_MEMORY_LOG=0`). Zuordnung auf dem Host: `podman logs -t zvg-immo | grep '\[memory\]'`.

## Auktionsergebnisse

Jede versteigerte Auktion zeigt am Ende den erzielten Preis, „Niemand hat geboten“ oder, wenn die
Quelle nichts nennt, „Ergebnis nicht veröffentlicht“ (`unknown`, nur nach gelesenen Seiten oder wenn die Quelle die Losseite entfernt hat).
`awarded` ist ein Zuschlag, noch kein bestätigter Verkauf; `sold` nur, wenn die Quelle den Verkauf
bestätigt; eine Miete ist nie `sold`; `not_sold` („Nicht verkauft“) sagt nichts über Gebote. `no_bid` nur mit Beleg der Quelle, nie aus einem leeren Feld.
Jeder Crawler hat `fetchResult` oder begründet mit `resultsUnavailable`, warum die Quelle nichts
hergibt (Test `server/crawlers/result-coverage.test.ts`; seine Liste ungeprüfter Plattformen wird
nur kürzer).
Der Task `results` (alle 3 h, `server/utils/tasks/results-run.ts`, unterliegt dem
Automatik-Schalter für Crawls und pausierten Ländern) speichert in `auction_results`.
`fetchResult` wirft, wenn die Seite keine Losseite ist: ein Fehler zählt nicht als Versuch,
die Auktion rückt 24 h nach hinten, ab 14 Fehlern in Folge 30 Tage (nie aufgeben: sonst gingen
bei einem Portalausfall Ergebnisse verloren). Einzige Ausnahme: wirft es `SourcePageGoneError`
(`server/utils/source-page-gone.ts`; bisher nur `se-kronofogden` bei 404/410) beim mindestens
fünften Fehler in Folge, wird `unknown` gespeichert und nicht mehr gefragt; ein vorläufiges
Ergebnis bleibt. Bei 429 (oder 503 mit `Retry-After`) wirft es `SourceRateLimitedError`
(`throwIfRateLimited`): nichts wird geschrieben, die Plattform ruht bis zum nächsten Lauf.
Zeilen ohne `outcome` werden nie angezeigt.
Kann sich ein Ergebnis noch ändern (offene Frist für ein höheres
Gebot oder schriftliche Anbote), liefert `fetchResult` es als `final` mit `recheckAt`: es wird als
vorläufig (`provisional`) gezeigt und dann erneut geprüft. Ein Fehler oder ein `pending` bei dieser
Prüfung lässt Ergebnis und Stand stehen. Veröffentlicht sie Ergebnisse als eigene Meldung (`at-edikte`), sucht der
Crawler sie über die Angaben in `ResultRef`; ist die Zuordnung nicht eindeutig, bleibt es `pending`.

## Abfragen an Portale und Datendienste

`server/utils/host-limiter.ts` legt sich (Nitro-Plugin `host-limiter.ts`) um das globale `fetch` und begrenzt je Domain aus `HOST_LIMITS` die parallel auf Antwort wartenden Anfragen (4; Body-Downloads zählen nicht) und den Abstand zwischen Anfragen (200 ms; `agi` 2 / 1 s). Nach 429 (dreimal 10 s, dann verdoppelnd; `Retry-After` zählt) oder 403 auf zehn verschiedenen URLs in Folge pausiert die Domain; längere Pausen werfen `SourceRateLimitedError`, Enrich überspringt die Plattform dann. Liefert ein Portal seine Ablehnung als HTML-Seite mit Status 200 (`notar.sk`), macht `refusalNotice` daraus eine 429, damit sie nie als Inhalt gelesen wird. **Neue Portale in `HOST_LIMITS` eintragen**, sonst sind sie ungedrosselt. `fetch` aus `undici` muss selbst `hostLimiter.wrap` nutzen. Die 403-Pause verdoppelt sich, solange die Domain weiter ablehnt (30 min bis 24 h), und beginnt wieder bei 30 min, sobald nach der Pause eine Anfrage gelingt (Status < 400). `alo` und `pl` drosseln selbst und fehlen dort absichtlich; ihre Sperren legen sie mit `notePause` im Limiter ab. Pausen samt Stufe liegen in `app_settings` (`host_pauses`, `host-pause-store.ts`) und überstehen Neustarts; eine gespeicherte Stufe wird nicht mehr geladen, wenn ihre Pause 7 Tage oder länger vorbei ist. Von `alo` werden nur die langen Sperren gespeichert, seine Eskalation, kurzen Pausen und der Anfrageabstand beginnen nach einem Neustart von vorn. Der CAPTCHA-Cooldown von `boe` (24 h) steht getrennt in `.cache_zvg/boe-state.json`, seine Limiter-Pausen in `host_pauses`. Von Hand aufheben: App stoppen, die Zeile `host_pauses` in `app_settings` bzw. die BOE-Datei löschen, App starten. Parallelität, Abstand und die 403-Zählung gelten pro Prozess.

## Modulgrößen

Produktionsdateien unter `server`, `components`, `composables`, `pages`, `lib`
und `types` bleiben bei höchstens 500 Zeilen. Der CI-Size-Gate in
`.github/workflows/ci.yml` prüft dies ohne Tests, Migrationen und Vendor-Code.
Bei Reprocess liegen Kandidaten/Input-Helper, Einzelauswertung und Orchestrierung
in getrennten Modulen unter `server/utils/tasks/`; Enrich trennt Auswahl, Worker
und Abschluss-Persistenz. Nitro registriert jede Datei in `server/tasks/` als
Task, dort liegen deshalb nur `defineTask`-Fassaden. Die öffentlichen Task- und
Utility-Importpfade bleiben Fassaden.

## Öffentliche Daten-Lesepfade

`/api/data/v1/auctions` liest über `server/utils/data-api-auction.ts` eine
schmale `PublicAuction`-Projektion mit parameterisierten Filtern, stabilem
`platform/external_id`-Sort, `COUNT(*)`, `LIMIT` und `OFFSET`. Die Collection
zeigt ausschließlich aktuelle (nicht abgelaufene) Auktionen; der einzelne
Detail-Endpunkt bleibt ein historischer Permalink. `auction-record.ts` bleibt
der separate, breite interne Detail-Leser.

`/api/auctions-geo` ist auch bei dem Legacy-Parameter `fetch=1` cache-only;
fehlende Geocodes erzeugt ausschließlich der exklusive geplante/Admin-Task. Der
crawlt nicht, sondern geocodiert gespeicherte aktuelle Auktionen ohne Koordinaten
(`server/utils/tasks/geocode-run.ts`); neue Auktionen also erst nach ihrem
ersten Enrich-Lauf. Plattformen ohne `enrichOne` sind Ausnahme: ihre Listendaten speichert schon der
Crawl (`server/utils/list-details-seed.ts`), weil spätere Läufe Auktionen aus der Datenbank
rekonstruieren.

„Aktuell" definiert allein `CURRENT_AUCTION_CONDITIONS`
(`server/utils/current-auction-sql.ts`): Datum nicht vorbei und vom letzten
erfolgreichen Crawl des eigenen Scopes noch gesehen. `auctionDateIso` ist die Uhrzeit
am Ort der Auktion, gespeichert als wäre sie UTC (`lib/auction-time.ts`); Crawler, deren
Portal echte Zeitpunkte liefert, rechnen mit `toAuctionWallClock` um, Anzeige immer über
`formatAuctionDate`. Verglichen wird mit der Ortszeit des Landes; ein Termin ohne Uhrzeit
gilt bis zum Ende seines Tages. Liefert ein Scope nach mindestens 20 Listings plötzlich 0,
zählt der Crawl nicht als erfolgreich (`IMPLAUSIBLE_DROP_TO_ZERO`, `crawl-state.ts`): die
Zeilen bleiben sichtbar. Geglaubt wird die 0 erst bei einem weiteren 0-Crawl mehr als 7 Tage
nach dem letzten Erfolg; datierte Auktionen laufen unabhängig davon mit ihrem Termin ab. `bg-alo` (private
Anzeigen ohne Termin) verschwindet zusätzlich, wenn 14 Tage lang kein Crawl die Anzeige bestätigt
hat, auch bei nicht erreichbarem Portal. Zeilen ohne `crawl_region`
laufen ab, sobald jeder Scope ihrer Plattform im Land danach erfolgreich lief.
`pages/search.vue` pollt nur den Cache-Fortschritt und bricht einen laufenden
Poll beim Stoppen ab. Detail-Reads für `location_enrichment` sind per
`platform` und `external_id` abgefragt und haben einen eigenen invalidierbaren
Key-Cache. Das Batch-Enrichment liest nur `readLocationEnrichmentStaleness` (Prüfzeit + Kontextquelle je Auktion, zwei Spalten) und je Batch-Auktion `readLocationEnrichment`; `readLocationEnrichmentCache` hält die ganze Tabelle (~800 MB JSON, dauerhaft im Heap) und gehört in keinen Task.
