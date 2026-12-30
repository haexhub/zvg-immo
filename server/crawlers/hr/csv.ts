/** `;`-separated CSV with quoted fields that hold separators and line breaks,
 *  one object per row keyed by the header. */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = []
  let row: string[] = []
  // A quoted field (with "" for a quote) or a plain one, then its terminator.
  const field = /("(?:[^"]|"")*"|[^;\r\n]*)(;|\r?\n|$)/g
  for (const [, raw = '', end] of text.replace(/^\uFEFF/, '').matchAll(field)) {
    row.push(raw.startsWith('"') ? raw.slice(1, -1).replaceAll('""', '"') : raw)
    if (end === ';') continue
    if (row.length > 1 || row[0] !== '') rows.push(row)
    row = []
  }
  const [header = [], ...body] = rows
  return body.map((cells) => Object.fromEntries(header.map((name, i) => [name, cells[i] ?? ''])))
}
