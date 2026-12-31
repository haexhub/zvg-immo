// Shortened detail pages of ponip.fina.hr with invented content, in the
// register's own markup.

interface SaleRow {
  kind: string
  area: string
  share?: string
  street?: string
  county?: string
  settlement?: string
  municipality?: string
  latitude?: string
  longitude?: string
}

export function hrDetailPage(opts: { objects?: readonly SaleRow[]; extra?: string } = {}): string {
  const objects = opts.objects ?? [
    { kind: 'dvor', area: '1.121,50 m2', share: 'Ne' },
    { kind: 'kuća', area: '199,00 m2', share: 'Ne' },
  ]
  const cells = (o: SaleRow) =>
    ['', o.kind, 'Primjer', o.area, o.settlement ?? 'Gornje Selo', o.street ?? 'Glavna 4', o.share ?? '', '1', '10/1', o.county ?? 'Šibensko-kninska', o.municipality ?? 'Rogoznica', '22203', o.latitude ?? '', o.longitude ?? '']
      .map((c) => `<td>${c}</td>`).join('')
  return `<html><body>
<table id="nekretnineDetaljiTablica"><tbody>
${objects.map((o) => `<tr>${cells(o)}</tr>`).join('\n')}
</tbody></table>
${opts.extra ?? ''}
</body></html>`
}

export function hrLicitatorPage(): string {
  const field = (label: string, value: string) =>
    `<div class="row"><div><p><strong>${label}</strong></p></div><div><span>${value}</span></div></div>`
  return hrDetailPage({
    extra: [
      field('Opis', 'Dvosobni stan'),
      field('Utvrđena vrijednost', '55.000,00 EUR'),
      field('Iznos jamčevine', '3.000,00 EUR'),
      '<a class="open_fancybox" href="slika/769"><img src="data:image/jpeg;base64,AAAA"></a>',
    ].join(''),
  })
}
