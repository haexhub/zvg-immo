import { describe, expect, it } from 'vitest'
import { parseCsv } from './csv'

describe('parseCsv', () => {
  it('keys rows by the header and strips the byte order mark', () => {
    expect(parseCsv('\uFEFF"a";"b"\n"1";2.50\n')).toEqual([{ a: '1', b: '2.50' }])
  })

  it('keeps separators, line breaks and doubled quotes inside quoted fields', () => {
    expect(parseCsv('"a";"b"\r\n"x;y\nz";"say ""hi"""')).toEqual([{ a: 'x;y\nz', b: 'say "hi"' }])
  })

  it('leaves a quote inside an unquoted field alone', () => {
    expect(parseCsv('a;b\n5" pipe;2')).toEqual([{ a: '5" pipe', b: '2' }])
  })
})
