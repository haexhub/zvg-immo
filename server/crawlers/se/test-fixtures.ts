export function detailHtmlWithShowingAddress(id: string): string {
  return `
    <h3 id="h-Adress">Adress</h3><p class="normal">Kvarnbyn 76, Burträsk</p>
    <h3 id="h-Kommun">Kommun</h3><p class="normal">Skellefteå kommun</p>
    <h3 id="h-Arendenummer">Ärendenummer</h3><p class="normal">F-${id}-25</p>
    <h2 id="h-Upplatelseform">Upplatelseform</h2><p class="normal">Äganderätt.</p>
    <div id="datumet">2026-08-27</div>
    <script>
      AppRegistry.registerInitialState('booking-${id}', {"showingAddress":"Kvarnbyn 76, 93794, Burtr\\u00e4sk"});
    </script>
  `
}

export function searchHtml(ids: string[], total: number, nextStartAtHit?: number): string {
  const links = ids
    .map((id) => `<a href="/${id}.html" class="h3rubrik" id="svlrid_${id}">Listing ${id}</a>`)
    .join('\n')
  const next = nextStartAtHit != null
    ? `<a href="?query=*&amp;startAtHit=${nextStartAtHit}">Visa nästa 10 &raquo;</a>`
    : ''
  return `${links}<span>Visar 1-10 av totalt ${total} träffar</span>${next}`
}

export function detailHtml(id: string): string {
  return `
    <h3 id="h-Adress">Adress</h3><p class="normal">Testgatan ${id}</p>
    <h3 id="h-Kommun">Kommun</h3><p class="normal">Umeå kommun</p>
    <h2 id="h-Upplatelseform">Upplatelseform</h2><p class="normal">Äganderätt.</p>
    <div id="datumet">2026-08-27</div>
  `
}
