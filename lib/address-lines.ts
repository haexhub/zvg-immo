// A comma followed by a postcode and a name: ", 21481 Lauenburg",
// ", 813 32 Hofors", ", 00-950 Warszawa", ", D-10115 Berlin". Not an area: ", 1220 m² Land".
const BEFORE_POSTCODE = /,\s*(?=(?:[A-Z]{1,2}-)?\d[\d-]{2,}(?: \d{2})?\s+(?!(?:m|qm|kvm|ha)(?![\p{L}]))\p{L})/gu

/**
 * Splits an address for two short lines, so the place stays readable when a
 * long street is cut off. Splits before the postcode, else at the first comma;
 * nothing is dropped. The second line is empty when there is no comma.
 */
export function addressLines(address: string): [string, string] {
  const text = address.trim()
  const comma = [...text.matchAll(BEFORE_POSTCODE)].at(-1)?.index ?? text.indexOf(',')
  if (comma <= 0) return [text, '']
  return [text.slice(0, comma).trim(), text.slice(comma + 1).trim()]
}
