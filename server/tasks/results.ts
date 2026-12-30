// Fetches what ended auctions went for (or that nobody bid) from the portals
// that publish it and stores it in auction_results. See
// server/utils/tasks/results-run.ts. Gated by the "automatic crawling" switch,
// since it asks the portals.

import { runResults } from '../utils/tasks/results-run'
import { runExclusiveTask } from '../utils/exclusive-task'
import { isAutomaticCrawlingEnabled } from '../utils/automatic-task-gate'

export default defineTask({
  meta: {
    name: 'results',
    description: 'Fetch the outcomes of ended auctions.',
  },
  async run() {
    if (!await isAutomaticCrawlingEnabled()) {
      console.log('[results] automatic crawling disabled — skipping scheduled run')
      return {}
    }
    return await runExclusiveTask('results', runResults)
  },
})
