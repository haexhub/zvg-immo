import { describe, expect, it } from 'vitest'
import { collectProblems, problemKey, serverValues, type ProblemSources } from './settings-problems'
import { EMPTY_COUNTS } from './settings-status'

const NOW = Date.parse('2026-12-25T12:00:00Z')
const run = (lastError: string | null, status = 'idle') => ({ status, startedAt: null, finishedAt: null, lastResult: null, lastError })

function sources(overrides: Partial<ProblemSources> = {}): ProblemSources {
  return {
    llmStopped: false,
    operations: {
      app: { startedAt: null, recentStarts: [], migration: { status: 'ready', updatedAt: null, error: null } },
      host: {
        available: true, reportedAt: '2026-12-25T11:59:00Z', database: null, recentFailures: [],
        app: { activeState: 'active', subState: 'running', restartCount: 5, recentRestartCount: 0, exitCode: 0, startedAt: null },
      },
    },
    runs: { enrichStatus: run(null), reprocessStatus: run(null), externalEnrichmentStatus: run(null) } as ProblemSources['runs'],
    outbound: { failedRecently: 0 },
    hostPauses: [],
    server: null,
    countries: { codes: ['de', 'bg'], counts: () => EMPTY_COUNTS },
    ...overrides,
  }
}

describe('collectProblems', () => {
  it('names a portal as long as its pause lasts', () => {
    const hostPauses = [{ host: 'boe.es', until: NOW + 60_000 }, { host: 'kip.net', until: NOW - 1 }]
    expect(collectProblems(sources({ hostPauses }), NOW)).toEqual([{ kind: 'hostPaused', ...hostPauses[0] }])
  })

  it('finds nothing when everything works or nothing is loaded', () => {
    expect(collectProblems(sources(), NOW)).toEqual([])
    expect(collectProblems({ llmStopped: null, operations: null, runs: null, outbound: null, hostPauses: null, server: null, countries: null }, NOW)).toEqual([])
  })

  it('names every server figure above its threshold', () => {
    const server = {
      disk: { total: 100, used: 92 }, memory: { total: 100, used: 50 }, swap: { total: 100, used: 60 },
      load: { load15: 6, cores: 4 }, restarts24h: 2, sample: null, history: [], daysUntilFull: null,
    }
    const problems = collectProblems(sources({ server }), NOW)
    expect(problems).toEqual([
      { kind: 'resource', metric: 'disk', level: 'critical', value: 0.92 },
      { kind: 'resource', metric: 'swap', level: 'warning', value: 0.6 },
      { kind: 'resource', metric: 'load', level: 'warning', value: 1.5 },
    ])
    expect(problems.map(problemKey)).toEqual(['resource:disk', 'resource:swap', 'resource:load'])
  })

  it('reads a host without swap as nothing used', () => {
    const none = { disk: null, memory: null, swap: { total: 0, used: 0 }, load: null, restarts24h: 0 }
    expect(serverValues(none).swap).toBe(0)
  })

  it('names the stopped AI, a failed run and failed messages', () => {
    const problems = collectProblems(sources({
      llmStopped: true,
      outbound: { failedRecently: 2 },
      runs: { enrichStatus: run('timeout'), reprocessStatus: run('old error', 'running'), externalEnrichmentStatus: run(null) } as ProblemSources['runs'],
    }), NOW)
    expect(problems).toEqual([
      { kind: 'llmStopped' },
      { kind: 'run', run: 'enrich', message: 'timeout' },
      { kind: 'messages', count: 2 },
    ])
  })

  it('reports a failed migration and a silent host before anything else', () => {
    const base = sources()
    const problems = collectProblems(sources({
      llmStopped: true,
      operations: {
        app: { ...base.operations!.app, migration: { status: 'failed', updatedAt: null, error: 'column missing' } },
        host: { ...base.operations!.host, reportedAt: '2026-12-25T11:00:00Z' },
      },
    }), NOW)
    expect(problems.map((problem) => problem.kind)).toEqual(['migration', 'host', 'llmStopped'])
  })

  it('names an AI provider that rejects every call, but not a single failed call', () => {
    const runs = (llmErrors: number) => ({
      reprocessStatus: { ...run(null), lastLlmError: '403 Forbidden', lastResult: { llmCalls: 5, llmErrors } },
    } as unknown as ProblemSources['runs'])
    expect(collectProblems(sources({ runs: runs(5) }), NOW)).toEqual([{ kind: 'llmFailing', message: '403 Forbidden' }])
    expect(collectProblems(sources({ runs: runs(1) }), NOW)).toEqual([])
  })

  it('does not miss a host reporter that was never installed', () => {
    const operations = sources().operations!
    expect(collectProblems(sources({ operations: { ...operations, host: { ...operations.host, available: false, reportedAt: null, app: null } } }), NOW)).toEqual([])
  })

  it('lists failed auctions per country and step, largest group first', () => {
    const problems = collectProblems(sources({
      countries: {
        codes: ['de', 'bg'],
        counts: (country, { stage }) => ({ ...EMPTY_COUNTS, error: stage === 'llm' ? (country === 'bg' ? 9 : 4) : 0 }),
      },
    }), NOW)
    expect(problems.map(problemKey)).toEqual(['auctions:bg:llm:', 'auctions:de:llm:'])
  })
})
