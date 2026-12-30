# Zwei Enrich-Läufe parallel

**Ziel:** Ein Länder-Enrich muss nicht mehr warten, bis der Lauf eines anderen Landes fertig
ist. Höchstens zwei Läufe gleichzeitig, nie zwei mit demselben Land.

**Nicht Ziel:** parallele External-Enrichment-Läufe. (Parallele Reprocess-Läufe kamen als
Folge-PR dazu: dieselbe Schlange und derselbe Grenzwert, gemeinsame KI-Parallelität.) Der automatische Lauf
über alle Länder bleibt allein: Er überschneidet sich mit jedem Land.

## Ausgangslage (haex.space, 2026-12-30)

Host 7,2 GB RAM, davon 3,0 GB verfügbar, 5,9 von 8 GB Swap belegt. Die App lag mit Enrich,
External Enrichment und Reprocess bei bis zu 1,37 GB RSS, ohne Speicherlimit und ohne
OOM seit dem letzten Start. Was ein zweiter Lauf zusätzlich kostet, ist nicht gemessen.
`prepareEnrichWork` liest je Lauf Abrufstatus, Artefaktversionen und Verkehrswert-Cache
als ganze Tabellen.

## 1. Folgeläufe brechen sich nicht mehr ab (eigener PR, zuerst)

`enrich.post.ts` startet nach dem Crawl Reprocess und External Enrichment als manuelle
Läufe. Dort gewinnt der neueste Lauf: Der Folgelauf von Land B bricht den von Land A ab.
Das passiert schon heute, wenn B in der Schlange hinter A stand, und parallel noch öfter.

- `runReprocessTask` und `runExternalEnrichmentTask` bekommen die Option `queue`; nur die
  Folgeläufe aus `enrich.post.ts` setzen sie. Direkte Klicks verhalten sich wie bisher.
- `runExclusiveTask` bricht heute ohne `queue` nur den zuletzt registrierten Lauf ab. Ist
  das ein wartender, läuft der aktive weiter. Ein neuer Lauf muss alle Vorgänger abbrechen.
- Preis: Ein Folgelauf wartet auch hinter einem laufenden Cron-Reprocess.
- Test: zwei Länder-Ketten nacheinander, beide Reprocess-Läufe werden fertig.

## 2. Schlange nach Länder-Scope

Neu in `server/utils/scoped-queue.ts`, genutzt nur von `runEnrichTask`:

- Ein Lauf hat eine Länderliste (`crawlScope`, beim automatischen Lauf alle).
- Er startet, wenn weniger als zwei Läufe aktiv sind und sich sein Scope weder mit einem
  aktiven noch mit einem **früher wartenden** Lauf überschneidet. So überholt niemand den
  wartenden Gesamtlauf.
- Er wartet wie `runExclusiveTask` auf die Migrationen.
- `isTaskActive('enrich')` bleibt für den Cron/Boot-Skip richtig.
- Einstellung „Parallele Enrich-Läufe“ unter `/settings/runs` (1–4), leer =
  `NUXT_ENRICH_LANES`, sonst 2. Mit 1 gilt das Verhalten von vorher.

Tests: disjunkte Länder laufen gleichzeitig, gleiche nacheinander, nie mehr als zwei, ein
wartender Gesamtlauf wird nicht überholt, ein Fehler gibt den Platz frei.

## 3. Ein Status für zwei Läufe

`task_run_status.enrich` bleibt ein Eintrag, die Oberfläche ändert sich nicht. Neu in
`server/utils/enrich-run-status.ts`, zwischen den Läufen und `task-runs.ts`:

- `running` und `startedAt` setzt der erste Lauf; ein zweiter leert Fehler und Warnungen nicht.
- `progress` ist die Summe der aktiven Läufe.
- `idle` erst, wenn der letzte endet. `lastResult` summiert die Zahlen (`durationMs`:
  Maximum), Warnungen und Fehler werden aneinandergehängt.
- `progressByCountry` darf nur Länder des eigenen Scopes enthalten. Heute legt ein
  Wiederholungslauf mit `identities` alle Länder mit 0 an (`enrich-worker.ts`, Vorbelegung
  von `regionsByCountry`) und würde den Stand des anderen Laufs überschreiben.

Unverändert: die Neustart-Markierung `enrich_unfinished_run` (nur automatische Läufe, die
sich weiterhin nicht überlappen), `task_run_errors` (je Auktion) und der Host-Limiter
(je Domain).

## 4. Ausrollen und messen

1. Vorher: `docker logs zvg-immo | grep '\[memory\]'` für einen einzelnen Länderlauf sichern.
2. Zwei große Länder gleichzeitig starten (etwa Italien und Griechenland) und RSS,
   `free -h` und Swap beobachten.
3. Unter `/settings/runs` auf 1 stellen (der Wert dort gilt vor der Umgebung), wenn die App über 2 GB geht, der Kernel
   sie beendet oder die Suche während der Läufe deutlich langsamer wird.

## Abschluss

`CLAUDE.md` (Abschnitt zu den manuellen Läufen) und den Kommentar an `runEnrichTask`
anpassen, `graphify update .` ausführen.
