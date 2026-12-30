# Plan

- SQL (`server/utils/auction-search-filters.ts`): `COALESCE(market_value_eur, starting_bid / Kurs)`, Kurse als ein jsonb-Parameter, keine Migration.
- In-Memory (`lib/auction-filters.ts`): dieselbe Regel für Alerts.
- Ohne Währung gilt Euro wie auf den Karten; ohne Kurs bleibt der Preis unbekannt.
