import { readCrawlActivity, type CrawlActivity } from '~/server/utils/crawl-activity'

export default defineEventHandler((): Record<string, CrawlActivity> => readCrawlActivity())
