import { runExclusiveTask } from '~/server/utils/exclusive-task'
import { captureOpsSample } from '~/server/utils/ops-samples'

export default defineTask({
  meta: {
    name: 'ops-sample',
    description: 'Store this hour\'s server measurement for /settings/dashboard.',
  },
  async run() {
    return await runExclusiveTask('ops-sample', async () => ({ result: { stored: await captureOpsSample() } }))
  },
})
