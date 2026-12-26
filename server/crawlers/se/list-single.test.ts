import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchListingById } from './list'
import { detailHtmlWithShowingAddress } from './test-fixtures'

const BASE = 'https://auktionstorget.kronofogden.se'

function withdrawnDetailHtml(id: string): string {
  return `
    <h3 id="h-Status">Status</h3><p class="normal">Utgår</p>
    <h3 id="h-Adress">Adress</h3><p class="normal">Testgatan ${id}</p>
    <h3 id="h-Kommun">Kommun</h3><p class="normal">Umeå kommun</p>
    <div id="datumet">2026-08-27</div>
  `
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('fetchListingById', () => {
  it('fetches and maps a single Kronofogden detail page without walking search pages', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const href = String(url)
      if (href === `${BASE}/101743.html`) {
        return new Response(detailHtmlWithShowingAddress('101743'), { status: 200 })
      }
      return new Response('not found', { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const auction = await fetchListingById('101743', 'se-kronofogden')

    expect(auction?.externalId).toBe('101743')
    expect(auction?.address).toBe('Kvarnbyn 76, 937 94 Burträsk')
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it('marks a listing withdrawn when Kronofogden reports the status Utgår', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      if (String(url) === `${BASE}/101867.html`) {
        return new Response(withdrawnDetailHtml('101867'), { status: 200 })
      }
      return new Response('not found', { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const auction = await fetchListingById('101867', 'se-kronofogden')

    expect(auction?.cancelled).toBe(true)
  })

  it('reports a listing the portal answers 404 for as missing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('not found', { status: 404 })))

    await expect(fetchListingById('999999', 'se-kronofogden')).resolves.toBeNull()
  })

  it('keeps a portal outage an error instead of reporting the listing as missing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 502 })))

    await expect(fetchListingById('999999', 'se-kronofogden')).rejects.toThrow('HTTP 502')
  })

  it('rejects non-numeric ids before fetching', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    await expect(fetchListingById('../nope', 'se-kronofogden')).resolves.toBeNull()

    expect(fetchMock).not.toHaveBeenCalled()
  })
})
