import tailwindcss from '@tailwindcss/vite'

export default defineNuxtConfig({
  compatibilityDate: '2025-04-01',
  extends: ['@haex-space/ui'],
  devtools: { enabled: true },
  ssr: true,
  modules: [
    '@nuxtjs/i18n',
    '@nuxt/eslint',
  ],
  css: ['~/assets/css/tailwind.css'],
  vite: {
    plugins: [tailwindcss()],
  },
  // .claude/worktrees and .worktrees hold full checkouts (each with its own
  // node_modules) created alongside this repo — without this, Nuxt's
  // watcher recurses into every one of them and can exhaust the system's
  // inotify watch limit before the dev server even starts.
  ignore: ['.claude/', '.worktrees/'],
  i18n: {
    baseUrl: 'https://zvg.haex.cloud',
    langDir: 'locales',
    locales: [
      { code: 'de', language: 'de-DE', name: 'Deutsch', file: 'de.json' },
      { code: 'en', language: 'en-US', name: 'English', file: 'en.json' },
    ],
    defaultLocale: 'de',
    // No URL prefix — locale is a cross-cutting preference (cookie/account),
    // not a routable resource. Keeps every existing route/link unchanged.
    strategy: 'no_prefix',
    detectBrowserLanguage: {
      useCookie: true,
      cookieKey: 'zvg_locale',
      // Persists the switcher choice; overridden after login by the account
      // preference sync in composables/useLocalePreference.ts.
      alwaysRedirect: false,
    },
    experimental: {
      // v10's Nitro-side detection has a known cold-start race: the first
      // SSR request to any given route can hit useI18nContext() before the
      // "request" hook that populates it has run, throwing "Nuxt I18n
      // server context has not been set up yet" (nuxt-modules/i18n#3901).
      // We use strategy: 'no_prefix' with no path-based locale routing, so
      // this feature buys us nothing — disabling it avoids the crash.
      nitroContextDetection: false,
    },
  },
  app: {
    head: {
      // Locale-aware title/description are set reactively in app.vue via
      // useHead() (i18n's 'site.*' keys) — only the locale-independent meta
      // stays here.
      meta: [
        { charset: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      ],
      link: [{ rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }],
    },
  },
  runtimeConfig: {
    // LLM fallback for the enrich task. Disabled when baseUrl is empty
    // (rules-only). Default provider is 'openai-compatible' — most backends
    // (OpenAI, Kimi/Moonshot, DeepSeek, Groq, Gemini via its OpenAI-compat
    // layer) speak the same wire format, so switching is a baseUrl/apiKey/
    // model env-var change, not a deploy of new code. Override per env:
    //   NUXT_EXTRACT_LLM_PROVIDER=openai-compatible
    //   NUXT_EXTRACT_LLM_BASE_URL=https://api.moonshot.ai/v1
    //   NUXT_EXTRACT_LLM_API_KEY=...
    //   NUXT_EXTRACT_LLM_MODEL=kimi-k3
    // 'claude-proxy' remains available (Anthropic-Messages-Format, via
    // haex-claude-proxy) as the transitional path:
    //   NUXT_EXTRACT_LLM_PROVIDER=claude-proxy
    //   NUXT_EXTRACT_LLM_BASE_URL=http://haex-claude-proxy:8080
    //   NUXT_EXTRACT_LLM_API_KEY=<optional proxy resolver token; required for api_key-backed Anthropic Batch>
    //   NUXT_EXTRACT_LLM_MODEL=claude-haiku-4-5
    // 'gemini-native' opts into Gemini's own API (not its OpenAI-compat layer)
    // for its one genuine extra capability, native PDF understanding — reads
    // scanned Gutachten correctly without a rasterize/OCR step:
    //   NUXT_EXTRACT_LLM_PROVIDER=gemini-native
    //   NUXT_EXTRACT_LLM_BASE_URL=https://generativelanguage.googleapis.com
    //   NUXT_EXTRACT_LLM_API_KEY=...
    //   NUXT_EXTRACT_LLM_MODEL=gemini-flash-latest (NOT gemini-2.5-flash — 404s for new keys)
    // Enrich runs at once (NUXT_ENRICH_LANES); the /settings value wins.
    enrichLanes: '',
    extractLlm: {
      provider: '',
      baseUrl: '',
      apiKey: '',
      model: 'claude-haiku-4-5',
      // Overrides reprocess's safe default of one LLM call per run. Raise
      // only after measuring the subscription budget: scheduled runs are
      // hourly, so a large cap can consume an entire weekly allowance in a
      // single day.
      //   NUXT_EXTRACT_LLM_MAX_PER_RUN=5
      maxPerRun: '',
      // How many candidates one reprocess run works on in parallel (each lane
      // is a request in flight against the provider's quota and a DB
      // connection). Empty → 1 (sequential). Overridable on /settings.
      //   NUXT_EXTRACT_LLM_CONCURRENCY=3
      concurrency: '',
      // Locked-out auctions (llm_failures >= MAX_LLM_FAILURES) the scheduled
      // run retries per run on top of maxPerRun, oldest attempt first and
      // outside that cap (see reprocess-locked-slice.ts). Empty → 10; 0 → off.
      // Each retry costs one to a few calls, so size it like maxPerRun.
      //   NUXT_EXTRACT_LLM_LOCKED_RETRY_PER_RUN=10
      lockedRetryPerRun: '',
      // Gemini Batch safety rail. The Gemini API doesn't expose a reliable
      // "am I Free/Paid Tier?" endpoint to API-key callers; AI Studio remains
      // the source of truth for the active tier/limits. Fail closed to "free"
      // and make paid/budgeted operation explicit later.
      //   NUXT_EXTRACT_LLM_GEMINI_BATCH_TIER=free|paid
      // Free defaults below intentionally fit under the AI Studio Free Tier
      // shape seen during setup (e.g. small RPD/RPM buckets): one mini-batch
      // per UTC day, with token/item caps so a full-country reprocess cannot
      // burn the day in one submission.
      //   NUXT_EXTRACT_LLM_GEMINI_FREE_BATCH_MAX_JOBS_PER_DAY=1
      //   NUXT_EXTRACT_LLM_GEMINI_FREE_BATCH_MAX_ITEMS=5
      //   NUXT_EXTRACT_LLM_GEMINI_FREE_BATCH_MAX_ESTIMATED_TOKENS=100000
      //   NUXT_EXTRACT_LLM_GEMINI_FREE_BATCH_POLL_INTERVAL_HOURS=6
      // Paid stays faster by default, but still bounded to keep one accidental
      // manual run from producing a monster JSONL job before proper budgets land.
      //   NUXT_EXTRACT_LLM_GEMINI_PAID_BATCH_MAX_ITEMS=300
      geminiBatchTier: 'free',
      geminiFreeBatchMaxJobsPerDay: 1,
      geminiFreeBatchMaxItems: 5,
      geminiFreeBatchMaxEstimatedTokens: 100_000,
      geminiFreeBatchPollIntervalHours: 6,
      geminiPaidBatchMaxItems: 300,
    },
    // Optional dga-ag.de account (server/crawlers/dga-ag/session.ts). Logged
    // in, the object detail page swaps its "Objektunterlagen" login-prompt
    // for a real per-object PDF (Energieausweis/Grundriss/Flurkarte) — the
    // public path only ever exposes the shared multi-lot auction catalog.
    // Empty → the crawler stays on that public-only path, unchanged.
    //   NUXT_DGA_AG_USERNAME=...
    //   NUXT_DGA_AG_PASSWORD=...
    dgaAg: {
      username: '',
      password: '',
    },
    // Sibling haex-claude-proxy container's own address — always deployed
    // regardless of which provider extractLlm.baseUrl currently points at
    // (e.g. gemini-native). Used only for the /settings OAuth setup flow
    // (server/utils/claude-proxy.ts), so it must NOT be derived from
    // extractLlm.baseUrl, which switches with the active extraction provider.
    //   NUXT_CLAUDE_PROXY_URL=http://haex-claude-proxy:8080
    claudeProxyUrl: '',
    // Bearer token that authenticates zvg-immo against haex-claude-proxy's
    // /setup/* endpoints. Same value must be set on both containers.
    //   NUXT_PROXY_SETUP_TOKEN=<openssl rand -hex 32>
    proxySetupToken: '',
    // Sibling haex-abacus-proxy container (Abacus.AI CLI wrapper) and its own
    // /setup/* bearer token — see server/utils/abacus-proxy.ts.
    //   NUXT_ABACUS_PROXY_URL=http://haex-abacus-proxy:8080
    //   NUXT_ABACUS_PROXY_SETUP_TOKEN=<openssl rand -hex 32>
    abacusProxyUrl: '',
    abacusProxySetupToken: '',
    // Sibling docling-serve container that turns PDF bytes into structured
    // Markdown before the LLM ever sees them (server/utils/extract/docling.ts).
    // Empty → the whole Docling step is skipped and document preparation keeps
    // its previous behaviour (pdftotext, or raw PDF bytes for providers with
    // native document understanding) — same graceful-degrade pattern as
    // extractLlm.baseUrl.
    //   NUXT_DOCLING_URL=http://docling-serve:5001
    doclingUrl: '',
    // Password protecting the /settings page — solo-deployment scope, no user
    // db. HMAC secret signs the session cookie.
    //   NUXT_SETTINGS_PASSWORD=<user-chosen>
    //   NUXT_SETTINGS_SESSION_SECRET=<openssl rand -hex 32>
    settingsPassword: '',
    settingsSessionSecret: '',
    // Set to '1' when this app runs behind a trusted reverse proxy (e.g.
    // Traefik in the sibling compose service) that overwrites
    // x-forwarded-for. Off by default so a directly-exposed instance can't
    // have its rate-limit buckets rotated by a spoofed header.
    //   NUXT_TRUST_FORWARDED_FOR=1
    trustForwardedFor: '',
    // Direct `pg` connection to the self-hosted Supabase `db` service, used
    // by server/utils/db.ts to run server/db/migrations/ on boot. Empty →
    // migrations are skipped (see db.ts) rather than failing hard.
    //   NUXT_DATABASE_URL=postgres://postgres:<pw>@db:5432/postgres
    databaseUrl: '',
    // Canonical server-side origin for links in outbound mail. Never derive
    // those links from the request Host header, which an untrusted proxy/client
    // can influence. Matches i18n.baseUrl above but remains server-only.
    //   NUXT_APP_ORIGIN=https://zvg.haex.cloud
    appOrigin: 'https://zvg.haex.cloud',
    // External market/risk datasets are ingested out-of-band into local or
    // Postgres-backed caches; detail pages only read location_enrichment.
    // Empty values keep the external-enrichment task inert unless overridden
    // from /settings's "Externe Datenquellen" card (server/utils/external-
    // data/config.ts — DB override > this env default > sources.ts's field
    // default), the same env/DB precedence server/utils/app-settings.ts's
    // LLM provider override already uses.
    //   NUXT_EXTERNAL_DATA_FR_DVF_CACHE_PATH=/app/.cache_zvg/external/fr-dvf.json
    //   NUXT_EXTERNAL_DATA_EU_FLOOD_RISK_GEO_JSON_PATH=/app/.cache_zvg/external/eu-flood-risk.geojson
    //   NUXT_EXTERNAL_DATA_EU_FLOOD_RISK_MAX_CACHE_AGE_DAYS=400
    //   NUXT_EXTERNAL_DATA_EEA_NOISE_SERVICE_BASE_URL=https://noise.discomap.eea.europa.eu/arcgis/rest/services/noiseStoryMap
    //   NUXT_EXTERNAL_DATA_COPERNICUS_EFFIS_CACHE_PATH=/app/.cache_zvg/external/copernicus-effis.json
    //   NUXT_EXTERNAL_DATA_COPERNICUS_EFFIS_MAX_CACHE_AGE_DAYS=400
    //   NUXT_EXTERNAL_DATA_OPEN_METEO_CLIMATE_SERVICE_URL=https://archive-api.open-meteo.com/v1/archive
    //   NUXT_EXTERNAL_DATA_OPEN_METEO_CLIMATE_TIMEOUT_MS=30000
    //   NUXT_EXTERNAL_DATA_EUROSTAT_TOURISM_NUTS_CACHE_PATH=/app/.cache_zvg/external/eurostat-tourism-nuts.json
    //   NUXT_EXTERNAL_DATA_EUROSTAT_TOURISM_NUTS_MAX_CACHE_AGE_DAYS=400
    externalData: {
      frDvfCachePath: '',
      euFloodRiskGeoJsonPath: '',
      euFloodRiskMaxCacheAgeDays: 400,
      eeaNoiseServiceBaseUrl: '',
      eeaNoiseTimeoutMs: 10_000,
      // Public, unauthenticated API, so unlike the entries above this one
      // carries a working default and needs no deployment config.
      camsAirQualityServiceUrl: 'https://air-quality-api.open-meteo.com/v1/air-quality',
      camsAirQualityTimeoutMs: 10_000,
      copernicusEffisCachePath: '',
      copernicusEffisMaxCacheAgeDays: 400,
      // Same public/unauthenticated shape as camsAirQualityServiceUrl above.
      openMeteoClimateServiceUrl: 'https://archive-api.open-meteo.com/v1/archive',
      openMeteoClimateTimeoutMs: 30_000,
      eurostatTourismNutsCachePath: '',
      eurostatTourismNutsMaxCacheAgeDays: 400,
    },
    // G1 Roh-Archiv (WP-3): Supabase Storage bucket for archived crawl
    // snapshots (server/utils/raw-archive.ts, storage-uploader.ts). Empty →
    // archiving stays local-only (blobs pile up in the outbox, nothing
    // uploads) — same graceful-degrade pattern as extractLlm.baseUrl above.
    // Uploads via the same service-role client as supabaseUrl/
    // supabaseServiceRoleKey below (server/utils/supabase.ts). Also requires
    // databaseUrl (the artifact_blobs/artifact_captures index lives in Postgres, see
    // server/db/schema/core.ts).
    //   NUXT_STORAGE_BUCKET=zvg-immo-raw-archive
    storageBucket: '',
    // WP-4: Supabase Storage bucket for extracted auction photos (public-read;
    // server/utils/image-storage.ts). Separate from storageBucket above — a
    // different lifecycle (photos can be re-extracted/replaced, the raw
    // archive is immutable). Empty → /api/auction-image serves only from the
    // local cache (.cache_zvg/images), same graceful-degrade pattern.
    //   NUXT_IMAGES_BUCKET=zvg-immo-images
    imagesBucket: '',
    // Local outbox for not-yet-uploaded archive blobs (docker-compose.yml
    // volume). Empty → defaults to .cache_zvg-style local dir under cwd.
    //   NUXT_RAW_OUTBOX_DIR=/app/.raw_outbox
    rawOutboxDir: '',
    // Internal Kong URL + service-role key for server/utils/supabase.ts
    // (getServiceClient()/getUserFromEvent()) — used by the saved-searches/
    // watchlist API routes. Server-only, unlike public.supabaseUrl below
    // (which the browser uses to talk to GoTrue directly).
    //   NUXT_SUPABASE_URL=http://kong:8000
    supabaseUrl: '',
    //   NUXT_SUPABASE_SERVICE_ROLE_KEY=<from scripts/generate-supabase-keys.mjs>
    supabaseServiceRoleKey: '',
    // App-level mailer for alert and lawyer-inquiry emails
    // (server/utils/mailer.ts, nodemailer over this connection string), used
    // by the outbound_deliveries worker (server/utils/outbound-delivery.ts).
    // Distinct from GoTrue's own separate SMTP config (docker-compose.yml's
    // `auth` service, GOTRUE_SMTP_*) for GoTrue's own transactional mail.
    // Empty → sendMail() is a no-op in dev only; in production every delivery
    // fails with `smtp_not_configured` and stays visible in the outbox.
    //   NUXT_SMTP_URL=smtps://user:pass@smtp.example.com:465
    smtpUrl: '',
    // Sender of the app mails (`Name <addr@example.com>` or a bare address).
    // Must be an address the SMTP account above may send as. Empty → dev default.
    //   NUXT_SMTP_FROM=zvg-immo <no-reply@example.com>
    smtpFrom: '',
    public: {
      // Self-hosted Umami visitor statistics (plugins/analytics.client.ts).
      // Either one empty → nothing is loaded or counted.
      //   NUXT_PUBLIC_UMAMI_SRC=https://stats.example.org/script.js
      //   NUXT_PUBLIC_UMAMI_WEBSITE_ID=<from the Umami dashboard>
      umami: { src: '', websiteId: '' },
      // Operator details for /impressum and /datenschutz; an empty name turns
      // both off (composables/useLegalNotice.ts).
      //   NUXT_PUBLIC_LEGAL_NAME=, _STREET=, _CITY=, _EMAIL=, _PHONE=
      legal: { name: '', street: '', city: '', email: '', phone: '' },
      // Browser-side Supabase Auth (GoTrue via Kong). Empty → useAuth()'s
      // client is never created and the login/signup pages show a
      // "not configured" state instead of throwing.
      //   NUXT_PUBLIC_SUPABASE_URL=http://localhost:8000
      supabaseUrl: '',
      //   NUXT_PUBLIC_SUPABASE_ANON_KEY=<from scripts/generate-supabase-keys.mjs>
      supabaseAnonKey: '',
      // Optional browser-side map tiles. When empty,
      // maps fall back to OpenStreetMap/Esri tiles, whose raster labels are
      // provider-defined and cannot be switched per UI locale.
      //   NUXT_PUBLIC_MAPTILER_API_KEY=<from MapTiler Cloud>
      maptilerApiKey: '',
      // MapTiler style IDs, rendered as vector tiles (lib/map-tiles.ts +
      // ol-mapbox-style) with labels re-localized to the current UI locale at
      // runtime — one style per mode covers every locale, unlike the old
      // raster tiles this replaced (label language was baked into the style,
      // needing a separate Map ID per language).
      maptilerStreetsMapId: '',
      maptilerSatelliteMapId: '',
    },
  },
  nitro: {
    experimental: {
      tasks: true,
      // Without this, vue-i18n's SSR composer context (unctx-based) can leak
      // or drop across concurrent requests under load, throwing "Nuxt I18n
      // server context has not been set up yet" for unrelated requests.
      asyncContext: true,
    },
    scheduledTasks: {
      // Every 6 hours: geocode stored current auctions that still lack
      // coordinates (no crawl — it reads what enrich persisted, so a new
      // listing gets its position on the first tick after its enrich run).
      // After the first bulk run the cache is hot; later ticks take seconds.
      '0 */6 * * *': ['geocode'],
      // Offset 30 min from geocode so their DB work doesn't overlap. Crawls,
      // fetches detail pages, and downloads/archives documents + photos for new
      // or changed listings — no extraction here (see 'reprocess' below), so
      // this keeps making progress regardless of LLM availability/budget.
      '30 */6 * * *': ['enrich'],
      // Hourly: crawl regions due for a refresh and write the persistent list
      // cache so /api/auctions serves from disk instead of hitting upstream on
      // every call. The task self-throttles per portal (crawl-cadence.ts), so
      // robust portals refresh hourly while rate-limited ones stay on a longer
      // interval — an always-on background watch for new/updated auctions.
      '0 * * * *': ['refresh'],
      // Every five minutes: retry durable mail deliveries. The worker locks
      // rows with SKIP LOCKED, so overlapping app instances are safe.
      '*/5 * * * *': ['outbound-delivery'],
      // Hourly, offset 15 min from refresh: runs regex rules + the LLM against
      // whatever 'enrich' has archived so far, scoped to the enabled admin
      // data sources — independent of enrich's own schedule (see
      // server/tasks/reprocess.ts). A stalled/rate-limited LLM only delays
      // this task, never crawling.
      '15 * * * *': ['reprocess'],
      // Every 30 minutes: check in-flight LLM Batch API jobs submitted by
      // explicit batch runs (see server/utils/extract/llm-batch.ts) and merge
      // completed results — jobs often finish well under the 24h SLA, so a
      // shorter tick than enrich's own 6h cadence gets results merged sooner.
      '*/30 * * * *': ['llm-batch-poll'],
      // Every 15 minutes: refresh cached external market/risk/location
      // overlays, one small batch (DEFAULT_BATCH_LIMIT in external-enrichment.
      // ts) at a time — a full unscoped sweep measured ~16h against
      // osm_local_elements' 25 queries/auction plus several HTTP adapters, far
      // longer than the 24h until the next run and than a manual Settings
      // trigger takes to collide with it via the shared runExclusiveTask
      // lock. Batches process the longest-stale auctions first, so newly
      // crawled or previously-superseded auctions are never stuck behind a
      // fixed scan order.
      '*/15 * * * *': ['external-enrichment'],
      // Every 3 hours, offset from the crawl tasks: outcomes of ended auctions
      // (price or no bid) from the portals that publish them.
      '45 */3 * * *': ['results'],
      // Daily: update only missing or re-geocoded auction_geo_metrics rows
      // against the current, complete geo_features epoch.  The task's
      // candidate query is incremental; keeping the epoch stable means a
      // normal run touches only newly changed auctions, never every listing.
      // A full geo_features rebuild scans tens of millions of OSM rows and
      // invalidates every metrics row, so it has no schedule of its own: see
      // geo-rebuild-check below.
      '0 5 * * *': ['build-auction-geo-metrics'],
      // Hourly: start the /settings geo-metrics rebuild chain once an OSM
      // import has changed the source data.
      '40 * * * *': ['geo-rebuild-check'],
      // Daily, offset 30 min from build-auction-geo-metrics: rebuild the
      // search-map tourism-intensity grid (server/tasks/build-tourism-grid.ts)
      // from geo_features. Cheap enough to run unconditionally every day
      // (aggregates a few hundred thousand already-normalized rows, not a
      // full OSM scan) — no incremental logic needed, unlike the metrics job
      // above.
      '30 5 * * *': ['build-tourism-grid'],
      // Monthly: refresh the local EU Flood Risk Areas polygon cache (see
      // server/tasks/import-eu-flood-risk-cache.ts) from the EEA's published
      // service, into whatever path the eu-flood-risk-areas source resolves to
      // — and stay inert while it has none, so this never paginates the whole
      // EU layer into a file no adapter opens. The Floods Directive reporting
      // cycle itself is six-yearly, so monthly is just a courtesy re-pull to
      // catch source corrections.
      '30 4 1 * *': ['import-eu-flood-risk-cache'],
      // Monthly, offset from the flood importer: refresh the local Copernicus
      // EFFIS MODIS burnt-area polygon cache (see server/tasks/import-
      // copernicus-effis-cache.ts) into whatever path the copernicus-effis
      // source resolves to — stays inert while unconfigured, same contract.
      // New fire seasons land in the source roughly annually, so monthly is
      // a courtesy re-pull, not a rate-limit concern.
      '0 5 1 * *': ['import-copernicus-effis-cache'],
      // Monthly, offset from the two importers above: refresh the Eurostat
      // regional tourism nights (NUTS2) + GISCO boundary cache backing the
      // search map's visitor-intensity overlay (see server/tasks/import-
      // eurostat-tourism-nuts-cache.ts) — stays inert while unconfigured,
      // same contract. Eurostat updates the underlying statistic at most a
      // couple of times a year, so monthly is a courtesy re-pull, not a
      // rate-limit concern; unlike the two importers above, this is a plain
      // unpaginated fetch, not a multi-minute crawl.
      '30 5 1 * *': ['import-eurostat-tourism-nuts-cache'],
      // Daily at a quiet hour: move cached photos of ended or vanished auctions into the
      // images bucket and drop the local copies (server/tasks/offload-images.ts).
      // The local image cache is by far the largest thing on the server volume,
      // and it only ever grows — every past auction keeps its photos forever.
      // Inert until NUXT_IMAGES_BUCKET is configured.
      '45 4 * * *': ['offload-images'],
      // Daily after the busy pipeline windows: persist the exact country-card
      // counts so Settings can compare today's work with prior days.
      '50 23 * * *': ['status-snapshot'],
      // Hourly server measurement for /settings/dashboard (server/tasks/ops-sample.ts).
      '5 * * * *': ['ops-sample'],
    },
    routeRules: {
      // Baseline hardening for every response; nothing in front of the app is
      // known to add these. frame-ancestors/X-Frame-Options stop clickjacking
      // of /settings and the lawyer inquiry form.
      // ponytail: no script-src/connect-src CSP yet — the app talks to
      // Supabase, MapTiler/OSM/Esri tiles and inlines Nuxt payload scripts, so
      // a restrictive policy needs nonce support and an origin allow-list
      // tested against every map/auth flow before it can be enforced; start it
      // as Content-Security-Policy-Report-Only.
      '/**': {
        headers: {
          'Content-Security-Policy': "frame-ancestors 'none'",
          'X-Frame-Options': 'DENY',
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'strict-origin-when-cross-origin',
        },
      },
      // /api/auctions and /api/auctions-geo query Postgres per request and send
      // no-store themselves: their results depend on the full filter/pagination
      // query and, for the geo endpoint, on a geocode cache that grows while the
      // client polls — an SWR route rule would freeze geocodedCount after the
      // first hit.
      // /api/regions depends on the admin-enabled country scope and must
      // reflect changes immediately; that handler sends no-store.
      // WP-7: rate table refreshes at most every 24h anyway (exchange-rate.ts's
      // own TTL); swr avoids re-doing that disk-cache read on every request.
      '/api/exchange-rates': { swr: 86400 },
      // Every auction URL in one query; search engines re-fetch it far less often
      // than hourly, and the anonymous route must not hit Postgres per request.
      '/sitemap.xml': { swr: 3600 },
    },
  },
})
