# Besucherstatistik mit Umami

**Ziel:** sehen, wie viele Besucher die Seite finden und woher sie kommen.

**Server** (Ansible-Rolle `zvg-immo`): Container `zvg-immo-umami`, eigene Datenbank und
eigener Benutzer in der vorhandenen Postgres, öffentlich unter einem frei setzbaren
Hostnamen (Standard `stats.<domain_name>`). Die Statistik hängt an der Website-ID, ein
Domainwechsel der App ändert daran nichts.

**App:** `plugins/analytics.client.ts` meldet Seitenaufrufe, nur wenn
`NUXT_PUBLIC_UMAMI_SRC` und `NUXT_PUBLIC_UMAMI_WEBSITE_ID` gesetzt sind. `/settings`,
`/admin` und `/reset-password` zählen nicht; URLs und Referrer behalten nur `utm_*`
(`lib/analytics.ts`), damit Suchfilter, Standorte und Tokens nicht gespeichert werden.

**Offen:** Datenschutzerklärung und Impressum.
