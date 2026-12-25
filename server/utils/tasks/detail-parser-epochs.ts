/** Detail pages parsed before a platform's entry here miss fields the parser
 *  has learned since, so enrich fetches them once more. Set the entry to the
 *  time of the change when a detail parser starts returning more. */
export const DETAIL_PARSER_EPOCHS: Readonly<Record<string, string>> = {}

/** Whether a stored detail fetch predates the platform's last parser change. */
export function detailParserOutdated(
  platform: string,
  detailFetchedAt: string,
  epochs: Readonly<Record<string, string>> = DETAIL_PARSER_EPOCHS,
): boolean {
  const epoch = epochs[platform]
  return epoch != null && Date.parse(detailFetchedAt) < Date.parse(epoch)
}
