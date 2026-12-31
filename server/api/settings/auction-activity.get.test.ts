import { beforeEach, describe, expect, it, vi } from 'vitest'
import { trackAuctions } from '~/server/utils/auction-activity'

vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)
vi.stubGlobal('createError', (input: { statusCode: number; statusMessage: string }) => Object.assign(new Error(input.statusMessage), input))
let query: Record<string, unknown> = {}
vi.stubGlobal('getQuery', () => query)

const { default: handler } = await import('./auction-activity.get')
const call = () => (handler as unknown as (event: unknown) => unknown)({})

describe('GET /api/settings/auction-activity', () => {
  beforeEach(() => { query = { country: 'HR', stage: 'llm' } })

  it('accepts one key or several', () => {
    const run = trackAuctions('llm', [{ platform: 'hr-fina', externalId: '1', country: 'hr' }])
    query.key = 'hr-fina:1'
    expect(call()).toMatchObject({ running: true, active: [], states: { 'hr-fina:1': 'waiting' } })
    query.key = ['hr-fina:1', 'hr-fina:2']
    expect(call()).toMatchObject({ running: true, active: [], states: { 'hr-fina:1': 'waiting' } })
    run.end()
  })

  it('rejects a missing country and an unknown stage', () => {
    query = { stage: 'llm' }
    expect(call).toThrow('country')
    query = { country: 'hr', stage: 'osm' }
    expect(call).toThrow('stage')
  })
})
