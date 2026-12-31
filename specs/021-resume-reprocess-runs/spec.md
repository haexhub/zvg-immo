# 020: Extraktionsläufe überstehen Neustarts

## Problem

Ein Neustart (meist ein Deployment) bricht laufende Extraktionsläufe ab. Crawl-Läufe
werden danach fortgesetzt (`enrich_pending_runs`), Reprocess-Läufe nicht: manuelle
gehen verloren, und der Boot-Lauf entfällt, wenn der letzte Lauf vor weniger als
30 Minuten begann.

## Anforderungen

- FR-1: Jeder Reprocess-Lauf, manuell, Cron oder Boot (auch wartend), steht bis zu
  seinem Ende in `app_settings` (`reprocess_pending_runs`), mit seinen Optionen. Er
  endet auch durch Fehler oder durch Ablösung und wird dann entfernt. Es gibt
  höchstens einen Cron-/Boot-Eintrag; ein neuer ersetzt den alten.
- FR-2: Nach dem ersten Neustart reiht die App alle offenen Läufe direkt nach den
  Migrationen wieder ein, in der Reihenfolge der Anforderung. Bringen Neustarts
  keinen Fortschritt, wartet jeder Lauf 1, 2, 4, 8, höchstens 10 Minuten, und zwar
  in der Warteschlange: er behält seinen Platz. Ein fortgesetzter Cron-/Boot-Lauf
  wiederholt den Versuch gesperrter Auktionen nicht, wenn er schon gestartet war. Fortgesetzte
  Läufe lösen sich nicht gegenseitig ab; der Boot-Lauf 90 s später entfällt,
  solange sie laufen oder warten. Bei abgeschalteter KI-Automatik werden
  Cron-/Boot-Läufe verworfen.
- FR-3: Jeder Lauf hält fest, wann er die Warteschlange erstmals verlassen hat und
  wie viele Auktionen er dem LLM vorgelegt hat. Fortgesetzt bearbeitet er keine
  Auktion erneut, für die seit diesem Start ein LLM-Versuch gespeichert wurde
  (`llm_last_attempted_at`). Ein noch wartender Lauf filtert nichts. „Force“,
  „Fehlgeschlagene erneut“ usw. bleiben erhalten, ohne schon bezahlte Aufrufe zu
  wiederholen. Ein vom Provider nie beantworteter Aufruf gilt dabei als Versuch
  (er ist als solcher gespeichert); die Auktion bleibt offen für den nächsten
  regulären Lauf. Beim Neustart noch laufende Aufrufe werden wiederholt.
- FR-4: `limit` und das Budget je Lauf zählen über den Neustart hinweg: die eigenen
  versuchten Auktionen werden abgezogen. Das Budget zählt LLM-Aufrufe; bei
  Map-Reduce und Fallbacks (mehrere Aufrufe je Auktion) ist der Abzug eine
  Näherung.
- FR-4a: Ein neuer manueller Lauf entfernt beim Speichern die Einträge der Läufe,
  die ein Land mit ihm teilen, auch Extraktions-Folgeläufe in
  `enrich_pending_runs`.
- FR-5: Die erzwungene Extraktion nach einem Länder-Crawl läuft nach einem
  Neustart ebenfalls mit „Force“ für den Rest (bisher: ohne). Sie steht weiter nur
  in `enrich_pending_runs`, samt Fortschritt. Ein Eintrag ohne Startzeit (vor
  dieser Änderung gespeichert) filtert ab seiner Anforderung.
- FR-6: Absturzschleifen: nach 20 Starts, ohne dass ein Lauf endet oder 50
  Auktionen dem LLM vorgelegt und gespeichert werden (auch bei Folgeläufen), werden die offenen Läufe verworfen.
## Nicht enthalten

UI-Änderungen. Externe Anreicherung und andere Tasks.
