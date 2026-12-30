import { describe, expect, it } from 'vitest'
import { isTrackedPath, toAnalyticsUrl } from './analytics'

describe('isTrackedPath', () => {
  it('excludes admin, settings and password reset pages', () => {
    for (const path of ['/settings', '/settings/runs', '/admin/auktion/de/1', '/reset-password', '/Settings/runs', '/Reset-Password']) {
      expect(isTrackedPath(path)).toBe(false)
    }
  })

  it('tracks public pages, also ones that merely share a prefix', () => {
    for (const path of ['/', '/search', '/objekt/de/1', '/administration']) {
      expect(isTrackedPath(path)).toBe(true)
    }
  })
})

describe('toAnalyticsUrl', () => {
  it('drops search filters, location parameters and the hash', () => {
    expect(toAnalyticsUrl('/search?nearLat=52.5&nearLng=13.4&country=de#map')).toBe('/search')
  })

  it('keeps campaign parameters', () => {
    expect(toAnalyticsUrl('/search?q=haus&utm_source=reddit&utm_medium=post')).toBe(
      '/search?utm_source=reddit&utm_medium=post',
    )
  })

  it('cleans an absolute referrer and keeps its origin', () => {
    expect(toAnalyticsUrl('https://www.google.com/search?q=x')).toBe('https://www.google.com/search')
  })

  it('keeps an empty referrer empty', () => {
    expect(toAnalyticsUrl('')).toBe('')
  })
})
