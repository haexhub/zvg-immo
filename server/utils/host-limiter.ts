// Politeness limiter for the portals and data services this app scrapes: a
// per-host cap on parallel requests, a minimum gap between their starts, and a
// pause once a host answers 429 (or 403 again and again). server/plugins/
// host-limiter.ts puts it around the global fetch and keeps the pauses across
// restarts (host-pause-store.ts).

import { SourceRateLimitedError } from './source-rate-limit'

/** Global fetch's and undici's input types. */
type FetchInput = string | URL | { url: string }

interface FetchResult {
  status: number
  headers: { get(name: string): string | null }
}

export interface HostLimit {
  concurrency: number
  gapMs: number
  /** Text of an HTML page this host serves with status 200 to refuse a request. */
  refusalNotice?: string
}

const DEFAULT_LIMIT: HostLimit = { concurrency: 4, gapMs: 200 }

// Keyed by domain, subdomains included. A host not listed here is not touched
// (LLM providers, storage, sidecars). Add new portals. alo.bg and
// licytacje.komornik.pl are left out on purpose: their crawlers pace themselves.
export const HOST_LIMITS: Record<string, HostLimit> = {
  ...Object.fromEntries([
    'zvg-portal.de', 'zvg.com', 'xn--zvbaw-ova.de', 'edikte.justiz.gv.at', 'biddit.be',
    'pravosudje.ba', 'eauction24.gr', 'kronofogden.se', 'tvangsauktioner.dk', 'licitor.com',
    'avoventes.fr', 'huutokaupat.com', 'oksjonikeskus.ee', 'eaukcionai.lt', 'e-leiloes.pt',
    'e-arveres.mnv.hu', 'sodnedrazbe.si', 'izsoles.ta.gov.lv', 'zapori.mjs.bg', 'bcpea.org',
    'bulgarianhouse.com', 'kip.net', 'ontariotaxsales.ca', 'portaldrazeb.cz', 'island.is',
    'auctionhouse.co.uk', 'bid4assets.com', 'bundesimmobilien.de', 'dga-ag.de', 'diia.de',
    'ponip.fina.hr',
    'boe.es', 'discomap.eea.europa.eu', 'maps.effis.emergency.copernicus.eu',
  ].map((host) => [host, DEFAULT_LIMIT])),
  // Serves a notice instead after about ten pages; the crawler waits that out.
  'notar.sk': { concurrency: 1, gapMs: 12_000, refusalNotice: 'povolený počet vyhľadávaní' },
  // Its refusal behaviour is unknown, and a first crawl asks for hundreds of pages.
  'justice.gov.sk': { concurrency: 1, gapMs: 2_000 },
  // A crawl reads the whole register twice, 16 entries a page.
  'executori.ro': { concurrency: 1, gapMs: 500 },
  // Answers 429 under load.
  'astegiudiziarie.it': { concurrency: 2, gapMs: 1_000 },
}

// The first few refusals without Retry-After are short enough to wait out, so a
// crawl is not dropped over a passing limit. After that the pause doubles.
const SHORT_PAUSE_MS = 10_000
const SHORT_PAUSES = 3
const LONG_PAUSE_MS = 60_000
const MAX_PAUSE_MS = 6 * 60 * 60_000
/** Longer pauses fail the request at once. Short, because the wait counts
 *  against the caller's own request timeout. */
const MAX_INLINE_WAIT_MS = 10_000
/** Distinct URLs answering 403 with nothing else in between. A few dead or
 *  private documents must not block a whole portal. */
const FORBIDDEN_STREAK = 10
/** Doubles each time the host is still refusing after the pause, up to a day. */
const FORBIDDEN_PAUSE_MS = 30 * 60_000
const MAX_FORBIDDEN_PAUSE_MS = 24 * 60 * 60_000
/** A level this long after its pause no longer says anything about the host. */
const FORGET_AFTER_MS = 7 * 24 * 60 * 60_000

/** What a restart must not forget about a host. */
export interface HostPause {
  until: number
  strikes: number
  forbiddenStrikes: number
}

export type HostPauses = Record<string, HostPause>

interface HostState {
  active: number
  queue: (() => void)[]
  nextStart: number
  blockedUntil: number
  strikes: number
  forbidden: Set<string>
  forbiddenStrikes: number
}

export function createHostLimiter(limits: Record<string, HostLimit>) {
  const states = new Map<string, HostState>()
  let changed: () => void = () => {}

  const urlOf = (input: FetchInput) => String(typeof input === 'string' || input instanceof URL ? input : input.url)

  function find(input: FetchInput): { host: string; limit: HostLimit } | null {
    let hostname: string
    try {
      hostname = new URL(urlOf(input)).hostname
    } catch {
      return null
    }
    const parts = hostname.split('.')
    for (let i = 0; i < parts.length - 1; i++) {
      const host = parts.slice(i).join('.')
      const limit = limits[host]
      if (limit) return { host, limit }
    }
    return null
  }

  function stateFor(host: string): HostState {
    let state = states.get(host)
    if (!state) states.set(host, state = { active: 0, queue: [], nextStart: 0, blockedUntil: 0, strikes: 0, forbidden: new Set(), forbiddenStrikes: 0 })
    return state
  }

  function release(state: HostState) {
    const next = state.queue.shift()
    if (next) next() // hands the slot over, `active` stays
    else state.active--
  }

  async function acquire(host: string, state: HostState, limit: HostLimit, signal?: AbortSignal | null) {
    signal?.throwIfAborted()
    throwIfBlockedLong(host, state)
    if (state.active < limit.concurrency) state.active++
    else {
      await new Promise<void>((resolve, reject) => {
        const grant = () => {
          signal?.removeEventListener('abort', onAbort)
          resolve()
        }
        const onAbort = () => {
          state.queue.splice(state.queue.indexOf(grant), 1)
          reject(signal!.reason)
        }
        state.queue.push(grant)
        signal?.addEventListener('abort', onAbort, { once: true })
      })
    }
    try {
      // Re-checked after every sleep: another request may have been refused meanwhile.
      for (;;) {
        signal?.throwIfAborted()
        throwIfBlockedLong(host, state)
        const wait = Math.max(state.blockedUntil, state.nextStart) - Date.now()
        if (wait <= 0) break
        await sleep(wait, signal)
      }
      state.nextStart = Date.now() + limit.gapMs
    } catch (err) {
      release(state)
      throw err
    }
  }

  function record(host: string, state: HostState, res: FetchResult, url: string) {
    const now = Date.now()
    const retryAfter = parseRetryAfter(res.headers.get('retry-after'))
    if (res.status === 403) {
      // Answers to requests sent before the pause say nothing new.
      if (now < state.blockedUntil) return
      if (state.forbidden.add(url).size >= FORBIDDEN_STREAK) {
        state.forbidden.clear()
        state.forbiddenStrikes++
        const ms = FORBIDDEN_PAUSE_MS * 2 ** (state.forbiddenStrikes - 1)
        pause(host, state, ms, `HTTP ${res.status}`, MAX_FORBIDDEN_PAUSE_MS)
      }
      return
    }
    state.forbidden.clear()
    if (res.status === 429 || (res.status === 503 && retryAfter != null)) {
      // Requests already in flight when the pause began must not lengthen it,
      // unless the host now names a time of its own.
      if (now < state.blockedUntil) {
        if (retryAfter != null) pause(host, state, retryAfter, `HTTP ${res.status}`)
        return
      }
      state.strikes++
      const backoff = state.strikes <= SHORT_PAUSES
        ? SHORT_PAUSE_MS
        : LONG_PAUSE_MS * 2 ** (state.strikes - SHORT_PAUSES - 1)
      pause(host, state, retryAfter ?? backoff, `HTTP ${res.status}`)
    } else if (res.status < 400 && (state.strikes > 0 || state.forbiddenStrikes > 0)) {
      state.strikes = 0
      if (now >= state.blockedUntil) state.forbiddenStrikes = 0
      changed()
    }
  }

  function pause(host: string, state: HostState, ms: number, reason: string, maxMs = MAX_PAUSE_MS) {
    const until = Date.now() + Math.min(ms, maxMs)
    if (until <= state.blockedUntil) return
    state.blockedUntil = until
    console.warn(`[host-limiter] ${host}: ${reason}, pausing ${Math.round((until - Date.now()) / 1000)}s`)
    changed()
  }

  /** For a crawler that paces itself: keeps its pause here, so it survives a
   *  restart and shows in the settings. `key` is its host, with a suffix where
   *  only part of the site is refused. The crawler does its own logging. */
  function notePause(key: string, ms: number): void {
    const state = stateFor(key)
    const until = Date.now() + ms
    if (until <= state.blockedUntil) return
    state.blockedUntil = until
    changed()
  }

  function pausedUntil(key: string): number {
    return states.get(key)?.blockedUntil ?? 0
  }

  function snapshot(): HostPauses {
    const pauses: HostPauses = {}
    for (const [host, { blockedUntil: until, strikes, forbiddenStrikes }] of states) {
      const age = Date.now() - until
      if (age < 0 || (age < FORGET_AFTER_MS && (strikes > 0 || forbiddenStrikes > 0))) {
        pauses[host] = { until, strikes, forbiddenStrikes }
      }
    }
    return pauses
  }

  /** Adds pauses from an earlier process; what this one already knows wins. */
  function restore(pauses: HostPauses): void {
    for (const [host, saved] of Object.entries(pauses)) {
      if (Date.now() - saved.until >= FORGET_AFTER_MS) continue
      const state = stateFor(host)
      state.blockedUntil = Math.max(state.blockedUntil, saved.until)
      state.strikes = Math.max(state.strikes, saved.strikes)
      state.forbiddenStrikes = Math.max(state.forbiddenStrikes, saved.forbiddenStrikes)
    }
  }

  function onChange(listener: () => void): void {
    changed = listener
  }

  function wrap<I extends FetchInput, O extends { signal?: AbortSignal | null }, R extends FetchResult>(
    fetchImpl: (input: I, init?: O) => Promise<R>,
  ): (input: I, init?: O) => Promise<R> {
    return async (input, init) => {
      const match = find(input)
      if (!match) return await fetchImpl(input, init)
      const state = stateFor(match.host)
      await acquire(match.host, state, match.limit, init?.signal ?? (input instanceof Request ? input.signal : undefined))
      try {
        let res = await fetchImpl(input, init)
        if (match.limit.refusalNotice) res = await asRefusal(res, match.limit.refusalNotice)
        record(match.host, state, res, urlOf(input))
        return res
      } finally {
        release(state)
      }
    }
  }

  /** True while requests to this URL's host would be refused without being sent. */
  function isPaused(url: string): boolean {
    const match = find(url)
    return !!match && stateFor(match.host).blockedUntil - Date.now() > MAX_INLINE_WAIT_MS
  }

  return { wrap, isPaused, notePause, pausedUntil, snapshot, restore, onChange }
}

/** A notice read as content would be parsed, archived or handed to the LLM. */
async function asRefusal<R extends FetchResult>(res: R, notice: string): Promise<R> {
  if (!(res instanceof Response) || res.status !== 200 || !res.headers.get('content-type')?.includes('text/html')) return res
  const body = await res.clone().text()
  if (!body.includes(notice)) return res
  return new Response(body, { status: 429, headers: { 'content-type': 'text/html' } }) as Response & R
}

function throwIfBlockedLong(host: string, state: HostState) {
  const remaining = state.blockedUntil - Date.now()
  if (remaining > MAX_INLINE_WAIT_MS) {
    throw new SourceRateLimitedError(`${host} rate limit: not sending requests for ${Math.ceil(remaining / 60_000)} min`)
  }
}

/** Retry-After as milliseconds from now: delta seconds or an HTTP date. */
function parseRetryAfter(value: string | null): number | null {
  if (!value) return null
  const ms = /^\d+$/.test(value.trim()) ? Number(value) * 1000 : Date.parse(value) - Date.now()
  return Number.isFinite(ms) && ms > 0 ? ms : null
}

function sleep(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = () => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }
    const timer = setTimeout(done, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal!.reason)
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

export const hostLimiter = createHostLimiter(HOST_LIMITS)
