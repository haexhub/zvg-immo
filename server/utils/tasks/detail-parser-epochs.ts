const PARSER_OVERHAUL = '2026-12-25T18:45:00Z'

/** Detail pages parsed before a platform's entry here miss fields the parser
 *  has learned since, so enrich fetches them once more. Set the entry to the
 *  time of the change when a detail parser starts returning more. */
export const DETAIL_PARSER_EPOCHS: Readonly<Record<string, string>> = {
  agi: PARSER_OVERHAUL,
  // Asking price of voluntary auctions.
  'at-edikte': '2026-12-30T10:35:00Z',
  // "ukupan iznos" read as the total, old .doc attachments read.
  'ba-pravosudje': '2026-12-30T11:15:00Z',
  'bg-bcpea': PARSER_OVERHAUL,
  'bg-zapori': PARSER_OVERHAUL,
  boe: PARSER_OVERHAUL,
  'ca-ontariotaxsales': PARSER_OVERHAUL,
  'dga-ag': PARSER_OVERHAUL,
  'gb-auctionhouse': PARSER_OVERHAUL,
  // Picture galleries of the Fina Licitator lots.
  'hr-fina': '2026-12-31T10:15:00Z',
  'hu-mnv': PARSER_OVERHAUL,
  kip: PARSER_OVERHAUL,
  'lt-eaukcionai': PARSER_OVERHAUL,
  'lv-eizsoles': PARSER_OVERHAUL,
  'mv-zvgcom': PARSER_OVERHAUL,
  'pl-komornik': PARSER_OVERHAUL,
  'pt-eleiloes': PARSER_OVERHAUL,
  'si-sodnedrazbe': PARSER_OVERHAUL,
  'us-bid4assets': PARSER_OVERHAUL,
  zvbawu: PARSER_OVERHAUL,
  // Documents the court uploaded without a file ending are PDFs, too.
  'zvg-portal': '2026-12-26T18:45:00Z',
}

/** Whether a stored detail fetch predates the platform's last parser change. */
export function detailParserOutdated(
  platform: string,
  detailFetchedAt: string,
  epochs: Readonly<Record<string, string>> = DETAIL_PARSER_EPOCHS,
): boolean {
  const epoch = epochs[platform]
  return epoch != null && Date.parse(detailFetchedAt) < Date.parse(epoch)
}
