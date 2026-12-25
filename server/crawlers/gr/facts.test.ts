import { describe, expect, it } from 'vitest'
import { grAreas } from './facts'

describe('grAreas', () => {
  it('reads the size of a plot as land', () => {
    expect(grAreas('Αγροτεμάχιο 7329 τ.μ.', null, 7329)).toEqual({ livingAreaSqm: null, landAreaSqm: 7329 })
  })

  it('leaves the ambiguous "plot with building", storage and shares empty', () => {
    const none = { livingAreaSqm: null, landAreaSqm: null }
    expect(grAreas('Οικόπεδο με κτίσμα 171.88 τ.μ.', null, 171.88)).toEqual(none)
    expect(grAreas('Αποθήκη 8.10 τ.μ.', null, 8.1)).toEqual(none)
    expect(grAreas('Κατοικία 75 τ.μ.', 'Το 50% εξ αδιαιρέτου διαμερίσματος', 75)).toEqual(none)
  })

  it('keeps a flat whose share of the plot is stated in thousandths', () => {
    const text = 'με ποσοστό 50/1000 εξ αδιαιρέτου επί του οικοπέδου'
    expect(grAreas('Κατοικία 75 τ.μ.', text, 75).livingAreaSqm).toBe(75)
  })
})
