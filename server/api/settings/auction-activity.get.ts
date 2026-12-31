import { readAuctionActivity, type ActivityStage, type AuctionActivity } from '~/server/utils/auction-activity'

const MAX_KEYS = 200

export default defineEventHandler((event): AuctionActivity => {
  const query = getQuery(event)
  const country = String(query.country ?? '').trim().toLowerCase()
  if (!country) throw createError({ statusCode: 400, statusMessage: 'country fehlt.' })
  const stage = String(query.stage ?? '') as ActivityStage
  if (stage !== 'crawl' && stage !== 'llm') {
    throw createError({ statusCode: 400, statusMessage: 'stage muss crawl oder llm sein.' })
  }
  // `key` repeats once per visible row and arrives as a string when there is one.
  const keys = [query.key ?? []].flat().map(String).slice(0, MAX_KEYS)
  return readAuctionActivity(country, stage, keys)
})
