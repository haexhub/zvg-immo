import type { Auction } from '~/types/auction'

/** Photos a source embeds in its page (`data:` URLs, pl-komornik) only feed
 *  the photo pipeline, which mirrors them. At ~40 kB each they must not reach
 *  the database or the raw archive, where every record read would load them. */
export function withoutInlinePhotos(urls: string[] | null | undefined): string[] | null {
  const linked = urls?.filter((url) => !url.startsWith('data:')) ?? []
  return linked.length > 0 || urls?.length === 0 ? linked : null
}

/** Releases the embedded photos of an auction the pipeline is done with. */
export function dropInlinePhotos(auction: Auction): void {
  if (!auction.photoUrls?.some((url) => url.startsWith('data:'))) return
  auction.photoUrls = withoutInlinePhotos(auction.photoUrls) ?? undefined
}
