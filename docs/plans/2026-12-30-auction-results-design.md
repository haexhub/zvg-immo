# Auktionsergebnisse: Design

## Regel

Jede versteigerte Auktion, in jedem Land, online oder im Gerichtssaal, zeigt am Ende
den Preis, zu dem sie zugeschlagen oder verkauft wurde, oder dass niemand geboten hat.
Gibt die Quelle das nicht her, steht „Ergebnis nicht veröffentlicht“.

## Ausgänge

| `outcome` | Bedeutung | Anzeige |
|---|---|---|
| `sold` | Portal bestätigt den Verkauf | „Verkauft für …“ |
| `awarded` | Zuschlag, Verkauf noch nicht bestätigt | „Zuschlag: …“ |
| `bid_not_sold` | geboten, nicht verkauft | „Höchstgebot …, nicht verkauft“ |
| `highest_bid` | Höchstgebot; ob ein Zuschlag folgte, sagt die Quelle nicht | „Höchstgebot, Zuschlag nicht veröffentlicht“ |
| `not_sold` | nicht verkauft, über Gebote sagt die Quelle nichts | „Nicht verkauft“ |
| `no_bid_hearing` | im Termin kein Gebot; über schriftliche Angebote danach sagt die Quelle nichts | „Im Termin kein Gebot“ |
| `no_bid` | belegt ohne Gebot | „Niemand hat geboten“ |
| `cancelled` | abgebrochen oder abgesagt | „Auktion abgebrochen“ |
| `unknown` | Quelle nennt nach allen Versuchen nichts | „Ergebnis nicht veröffentlicht“ |

Ein leeres Feld ist nie `no_bid`. Ein Zuschlag kann nachträglich entfallen (Käufer zahlt
nicht; in Frankreich Nachgebot binnen 10 Tagen), deshalb die Trennung `awarded`/`sold`.

Kann sich ein Ergebnis nach Angabe der Quelle noch ändern (Überbot, schriftliche Anbote),
wird es sofort als vorläufig gezeigt und später erneut geprüft. Schlägt diese Prüfung fehl
oder nennt die Quelle nichts Neues, bleibt das gezeigte Ergebnis mit seinem Stand.

## Vermietungen

Beide Portale versteigern auch Miet- und Nutzungsrechte. Der Betrag ist dann eine Miete
(oft je Monat oder Jahr, der Zeitraum wird nicht gespeichert), kein Kaufpreis. Das Ergebnis
behält den Betrag und trägt `rental = true`. Ein Gewinner ist `awarded`, nie `sold`.

- Litauen: zweites Label im Status „Nuomos konkursai“.
- Lettland: „Izsoles veids: Nomas tiesību izsole“. Die Nosolītā cena kann PVN oder NĪN
  enthalten, die Sākumcena nicht.

## Speicherung

Eigene Tabelle `auction_results`, getrennt von den versionierten `auction_details`, damit
Crawl und KI-Lauf das Ergebnis nicht überschreiben. `outcome = NULL` heißt „noch offen“. `incl_extras` markiert lettische Preise „(ar PVN)“ oder „(ar papildu maksājumiem)“:
sie werden als „inkl. MwSt./Nebenkosten“ angezeigt, ohne Aufschlag zum Startpreis. Ein Aufschlag
entfällt auch, wenn er nur vom gerundeten Startpreis käme (Startpreis unter 100 oder 0 %).

## Ablauf

Crawler bieten optional `fetchResult`. Der geplante Task `results` wählt beendete Auktionen
ohne Ergebnis, ruft die gespeicherte Detailseite ab und speichert das Ergebnis. Offene
Ergebnisse werden nach 6 h, 1 d, 3 d, 7 d und 14 d erneut geprüft; der sechste erfolglose
Versuch setzt `unknown`. Abruffehler zählen nicht als Versuch: die Auktion rückt 24 h nach
hinten, und ab 14 Fehlern in Folge (etwa zwei Wochen) nur noch alle 30 Tage abgerufen. Sie wird
nie aufgegeben, sonst gingen bei einem Ausfall oder Umbau eines Portals Ergebnisse dauerhaft
verloren. `outcome` bleibt leer und es erscheint keine Karte: `unknown` heißt, die Seite wurde gelesen
und nennt nichts. 429 (oder 503 mit `Retry-After`) schreibt nichts und beendet den Lauf der
Plattform. Ein
gelungener Abruf setzt die Fehlerzahl zurück; eine Ratenbegrenzung schreibt nichts. Bereits gespeicherte
abgelaufene Auktionen werden so mit nachgeholt. Die Drosselung je Portal gilt weiter.

Verworfen: Einbau in Enrich. Enrich ist auf laufende Angebote ausgelegt.

## Quellen (Stichproben vom 30.12.2026, ohne Login)

| Plattform | Befund |
|---|---|
| `lt-eaukcionai` | Status „Įvyk…“ mit Verkaufspreis; „Neįvyk…“ mit höchstem Gebot, `0` = kein Gebot. Zurück bis 2013. |
| `lv-eizsoles` | „Nosolītā cena“ mit Betrag oder `-`, `-` bleibt offen (siehe unten). Zurück bis mindestens 2020. |
| `ee-oksjonikeskus` | Kein öffentliches Ergebnis gefunden. Lose in Neubewertung zeigen keinen Preis. |
| `fr-licitor` | Ergebnisseiten je Gerichtstermin; in der Stichprobe „Adjudication inconnue“ oder ohne Angabe. |
| `fr-avoventes` und alle übrigen | noch nicht geprüft |

### Lettland: was die Detailseite belegt

- Banner „Izsole noslēgusies …!“: Gebotsabgabe beendet. Mit Betrag ist es ein Zuschlag, auch
  als „Nosolītā cena (ar PVN)“ oder „(ar papildu maksājumiem)“.
- Banner „Izsole ir pārtraukta …!“: abgebrochen, auch wenn noch ein Betrag dasteht.
- Kein Banner: läuft noch („Aktuālais solījums“).
- `-` unter „Izsole noslēgusies“: Seiten mit und ohne Betrag unterscheiden sich sonst nicht.
  Die Liste „Izsole nav notikusi“ war in der Stichprobe leer, `-` kommt in „Izsole notikusi“
  vor. Ohne Beleg für „kein Gebot“ bleibt das Ergebnis offen und endet als `unknown`.

## Reihenfolge

1. Grundgerüst, Litauen, Lettland.
2. Prüfung aller übrigen Crawler: Gibt es Ergebnisse, ab wann, mit oder ohne Login?
3. Nachrüsten Land für Land, ergiebigste Quellen zuerst.

## Absicherung der Regel

CLAUDE.md erhält die Regel. Ein Registry-Test verlangt für jeden Crawler `fetchResult`
oder `resultsUnavailable` (Begründung). Die noch ungeprüften Plattformen stehen in einer
Liste im Test, die nur kürzer werden darf.
