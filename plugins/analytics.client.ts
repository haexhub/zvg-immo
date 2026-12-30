// Page views for Umami (cookie-free). Inert unless script URL and website ID
// are configured. Umami's auto tracking is off: it would send the full URL and
// count every search filter change as a page view.
import { isTrackedPath, toAnalyticsUrl } from '~/lib/analytics'

interface Umami {
  track: (build: (props: Record<string, unknown>) => Record<string, unknown>) => void
}

export default defineNuxtPlugin(() => {
  const { src, websiteId } = useRuntimeConfig().public.umami
  if (!src || !websiteId) return

  const router = useRouter()
  const queue: { url: string, referrer: string }[] = []
  let lastPath = ''
  let referrer = toAnalyticsUrl(document.referrer)

  function flush() {
    const umami = (window as Window & { umami?: Umami }).umami
    if (!umami) return
    // No title: at navigation time the document still has the previous page's.
    for (const view of queue.splice(0)) umami.track((props) => ({ ...props, title: undefined, ...view }))
  }

  router.afterEach((to, _from, failure) => {
    if (failure || to.path === lastPath) return
    lastPath = to.path
    if (!isTrackedPath(to.path)) return
    queue.push({ url: toAnalyticsUrl(to.fullPath), referrer })
    // Only the first view came from outside; repeating it would inflate the source.
    referrer = ''
    flush()
  })

  useHead({
    script: [{ src, defer: true, 'data-website-id': websiteId, 'data-auto-track': 'false', onload: flush }],
  })
})
