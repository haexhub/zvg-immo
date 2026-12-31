import type { RepesEntry } from './entry'

// Invented entries in the shape of the register's API.

export interface EntryOptions {
  id?: string
  caseId?: string
  date?: string
  type?: string
  category?: string
  name?: string
  price?: number
  currency?: string
  properties?: ReadonlyArray<[string, string]>
  gps?: string | null
}

export function repesEntry(o: EntryOptions = {}): RepesEntry {
  const { id = 'a1', caseId = 'ASG01_1', date = '2027-03-16T07:00', type = 'IMO', category = 'APT', name = 'Apartament cu 2 camere', price = 250000, currency = 'RON', properties = [['ROM', '2'], ['USU', '48.5']], gps = '45.75,21.22' } = o
  return {
    id,
    caseId,
    date,
    asset: {
      name,
      type,
      category,
      address: { street: 'Strada Exemplu', streetNo: '3', city: 'Timisoara', county: 'Timis', gpsLocation: gps },
      price: { value: price, currency },
      properties: properties.map(([propertyType, value]) => ({ propertyType, value })),
    },
  }
}
