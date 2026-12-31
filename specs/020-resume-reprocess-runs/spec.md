# 020: Manuelle Extraktionsläufe überstehen Neustarts

## Problem

Ein Neustart (meist ein Deployment) bricht laufende Extraktionsläufe ab. Crawl-Läufe
werden danach fortgesetzt (`enrich_pending_runs`), manuell gestartete
Reprocess-Läufe gehen verloren, samt Länderauswahl, Limit und „Force“.

## Anforderungen

- FR-1: Jeder manuelle Reprocess-Lauf (auch wartend) steht bis zu seinem Ende in
  `app_settings` (`reprocess_pending_runs`), mit seinen Optionen und dem Zeitpunkt
  der Anforderung. Er endet auch durch Fehler oder durch Ablösung durch einen
  neueren Lauf und wird dann entfernt.
- FR-2: Nach einem Neustart reiht die App alle offenen Läufe direkt nach den
  Migrationen wieder ein, in der Reihenfolge der Anforderung. Sie lösen sich dabei
  nicht gegenseitig ab. Der Boot-Lauf 90 s später entfällt, solange sie laufen
  oder warten.
- FR-3: Ein fortgesetzter Lauf bearbeitet keine Auktion erneut, für die seit der
  Anforderung ein LLM-Versuch gespeichert wurde (`llm_last_attempted_at`). „Force“,
  „Fehlgeschlagene erneut“ usw. bleiben damit erhalten, ohne schon bezahlte
  Aufrufe zu wiederholen. Ein vom Provider nie beantworteter Aufruf kann dabei als
  Versuch gelten (er ist als solcher gespeichert); die Auktion bleibt offen für den
  nächsten regulären Lauf.
- FR-4: `limit` und das Budget je Lauf zählen über den Neustart hinweg: die seit der
  Anforderung im Umfang des Laufs versuchten Auktionen werden abgezogen.
- FR-5: Die erzwungene Extraktion nach einem Länder-Crawl läuft nach einem
  Neustart ebenfalls mit „Force“ für den Rest (bisher: ohne). Sie steht weiter nur
  in `enrich_pending_runs`.
- FR-6: Absturzschleifen: nach 20 Starts, ohne dass ein Lauf endet oder 50
  Auktionen gespeichert werden, werden die offenen Läufe verworfen.
- Zeitgesteuerte und Boot-Läufe werden nicht gespeichert; der stündliche Lauf
  holt das Offene ohnehin nach.

## Nicht enthalten

UI-Änderungen. Externe Anreicherung und andere Tasks.
