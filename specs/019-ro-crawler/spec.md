# Rumänien: REPES-Register der Gerichtsvollzieher (`ro-repes`)

Quelle ist die öffentliche JSON-Schnittstelle von `prod.executori.ro/repes`, die die
REPES-Oberfläche selbst nutzt (ohne Anmeldung, von der robots.txt nicht gesperrt).

## Anforderungen

- Nur Immobilien (`IMO`) mit Termin ab heute. Zeiten der Schnittstelle sind UTC.
- Die Seiten (höchstens 16 Einträge) überschneiden sich und lassen Einträge aus. Der Crawl liest
  das Register in zwei Sortierungen und führt sie zusammen; fehlen mehr als 5 %, gilt er als
  unvollständig.
- Der Startpreis ist `startingBid` in RON oder EUR, nie ein Marktwert.
- Die Verkaufsmeldung (gescanntes PDF) ist Anhang und wird wie bei anderen Plattformen
  archiviert und extrahiert. Sie nennt Namen, Anschriften und Personenkennzahlen der
  Schuldner; der Operator hat das am 2026-12-31 so entschieden.
- Die Freitext-Beschreibung der Schnittstelle wird nicht übernommen, weil sie Schuldner nennt;
  die Beschreibung entsteht aus den strukturierten Feldern.
- Der Gutachtenwert aus der Extraktion gilt in der Währung des Angebots und wird in Euro
  umgerechnet. Er darf dem Startpreis entsprechen (erster Termin).
- Keine Ergebnisse: abgelaufene Termine bleiben in der Schnittstelle „aktiv“.
- OCR-Sprache `ron` im Image.

## Out of Scope

Fotos (kaum vorhanden), bewegliche Sachen, ausdrückliche Aktivierung des Landes.
