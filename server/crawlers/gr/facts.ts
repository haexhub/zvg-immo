/** The portal's one size figure means floor area or plot area depending on the
 *  kind that opens the listing name. */

// "Οικόπεδο με κτίσμα" (plot with a building) is left out: the figure is the
// building on some listings and the plot on others.
const PLOT = /^(?:Αγροτεμάχιο|Οικόπεδο)(?! με κτίσμα)/u
const FLOOR = /^(?:Κατοικία|Διαμέρισμα|Μονοκατοικία|Μεζονέτα|Γραφείο|Κατάστημα|Επαγγελματικ)/u
/** A fraction of the property itself is auctioned ("50% εξ αδιαιρέτου"). */
const SHARE = /(?<![\d/,.])(?:50\s?%|1\/[2-9]|[2-9]\/[3-9])\s*(?:\([^)]*\)\s*)?εξ[\s-]+αδιαιρέτου/u

export function grAreas(
  name: string | null,
  description: string | null,
  size: number | null | undefined,
): { livingAreaSqm: number | null; landAreaSqm: number | null } {
  const usable = typeof size === 'number' && size > 0 && !SHARE.test(description ?? '') ? size : null
  return {
    livingAreaSqm: name && FLOOR.test(name) ? usable : null,
    landAreaSqm: name && PLOT.test(name) ? usable : null,
  }
}
