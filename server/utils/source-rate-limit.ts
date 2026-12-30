/**
 * A source (portal) is currently refusing requests with rate limiting and its
 * crawler has already backed off as far as it is willing to. Thrown by a
 * crawler's fetch layer when it stops asking, so callers can tell "come back
 * later" apart from a per-auction failure: the enrich worker skips the rest of
 * that platform's detail fetches for the run instead of recording one error
 * per auction (alo.bg produced ~85,000 such rows in a week).
 */
export class SourceRateLimitedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SourceRateLimitedError'
  }
}

/** Also true for an error that wraps one as its `cause`. */
export function isSourceRateLimited(err: unknown): err is Error {
  for (let e = err; e instanceof Error; e = e.cause) {
    if (e instanceof SourceRateLimitedError) return true
  }
  return false
}

/** For a fetch that must tell "come back later" apart from a broken page: 429,
 *  or 503 that says when to return. */
export function throwIfRateLimited(res: Response): void {
  if (res.status === 429 || (res.status === 503 && res.headers.has('retry-after'))) {
    throw new SourceRateLimitedError(`${res.url || 'source'} refuses requests: HTTP ${res.status}`)
  }
}
