import { DASHBOARD_RANGES, readProcessingFigures, type DashboardRange } from '~/server/utils/dashboard-processing'

export default defineEventHandler((event) => {
  const range = String(getQuery(event).range ?? '24h')
  if (!Object.hasOwn(DASHBOARD_RANGES, range)) {
    throw createError({ statusCode: 400, statusMessage: 'range muss 24h, 7d oder 30d sein.' })
  }
  return readProcessingFigures(range as DashboardRange)
})
