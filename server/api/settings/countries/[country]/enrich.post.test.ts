import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('~/server/crawlers/registry', () => ({
  ensureEnabledCountriesLoaded: vi.fn(),
  isCountryEnabled: vi.fn(() => true),
  listRegisteredCountries: vi.fn(() => [{ code: 'de', name: 'Deutschland' }]),
}))
vi.mock('~/server/tasks/enrich', () => ({ runEnrichTask: vi.fn() }))

async function loadHandler(runEnrich: () => Promise<unknown>) {
  vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
  vi.stubGlobal('getRouterParam', () => 'de')
  vi.stubGlobal('readBody', async () => ({}))
  vi.stubGlobal('createError', (input: { statusCode: number; statusMessage: string }) => Object.assign(new Error(input.statusMessage), input))
  const { runEnrichTask } = await import('~/server/tasks/enrich')
  vi.mocked(runEnrichTask).mockImplementation(runEnrich as never)
  const handler = (await import('./enrich.post')).default as unknown as (event: unknown) => Promise<unknown>
  return { handler, runEnrichTask: vi.mocked(runEnrichTask) }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
  vi.clearAllMocks()
})

describe('/api/settings/countries/[country]/enrich', () => {
  it('answers before the run finishes and asks it for the follow-ups', async () => {
    const { handler, runEnrichTask } = await loadHandler(() => new Promise(() => {}))

    await expect(handler({})).resolves.toEqual({ started: true })
    expect(runEnrichTask).toHaveBeenCalledWith({
      country: 'de', force: true, recordCrawlScope: true, trigger: 'manual',
      followUps: { runExtraction: true, forceExtraction: false },
    })
  })

  it('keeps a failed crawl out of the HTTP response', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { handler, runEnrichTask } = await loadHandler(async () => { throw new Error('boom') })

    await expect(handler({})).resolves.toEqual({ started: true })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(runEnrichTask).toHaveBeenCalledTimes(1)
  })
})
