// Shortened detail pages of ponip.fina.hr with invented content, in the
// register's own markup.

interface PageOptions {
  id?: string
  end?: string
  note?: string
  highestBid?: string | null
  objects?: ReadonlyArray<{ kind: string; area: string; share?: string; street?: string; county?: string; settlement?: string; municipality?: string }>
}

const row = (label: string, value: string) =>
  `<div class="row"><div class="col-md-3"><p class="text-right"><strong>${label}</strong></p></div><div class="col-md-9">${value}</div></div>`

export function hrDetailPage(opts: PageOptions = {}): string {
  const { id = '57266', end = '28.01.2026. 11:59:59', note = 'Nema.', highestBid = '0,00 EUR' } = opts
  const objects = opts.objects ?? [
    { kind: 'dvor', area: '1.121,50 m2', share: 'Ne' },
    { kind: 'kuća', area: '199,00 m2', share: 'Ne' },
  ]
  const cells = (o: NonNullable<PageOptions['objects']>[number]) =>
    ['', o.kind, 'Primjer', o.area, o.settlement ?? 'Gornje Selo', o.street ?? 'Glavna 4', o.share ?? '', '1', '10/1', o.county ?? 'Šibensko-kninska', o.municipality ?? 'Rogoznica', '22203']
      .map((c) => `<td>${c}</td>`).join('')
  return `<html><body>
${row('Napomena', `<p><strong>${note}</strong></p>`)}
${row('ID nadmetanja', `<p class="">${id}</p>`)}
${row('Datum i vrijeme završetka nadmetanja', `<p class="">${end}</p>`)}
${highestBid === null ? '' : `<div class="row"><div class="col-md-3"><p id="trenutna-cijena-label">Iznos najviše ponude u nadmetanju</p></div><div class="col-md-9"><p id="trenutna-cijena"><span class="text-bold">${highestBid}</span></p></div></div>`}
<table id="nekretnineDetaljiTablica"><tbody>
${objects.map((o) => `<tr>${cells(o)}</tr>`).join('\n')}
</tbody></table>
</body></html>`
}
