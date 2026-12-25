# Validierung

1. `nix develop -c pnpm test`, `pnpm lint`, `pnpm typecheck`.
2. `grep -rnE "(text|bg|border)-(emerald|green|amber|yellow)-" components pages` findet nur das Logo (`SiteHeader.vue`, `pages/index.vue`).
3. `grep -rn "window.confirm" components pages` findet nichts.
4. `pnpm dev`, hell und dunkel:
   - Anmeldung, Settings, Detailseite: Erfolg grün, Warnung gelb, lesbar.
   - Die vier Löschaktionen: Abbrechen, Escape, Bestätigen.
   - Karten-Popup in `/search`: Fläche und Button lesbar.

Keine `data-model.md` und keine `contracts/`: die Änderung hat weder Daten noch Schnittstellen.
