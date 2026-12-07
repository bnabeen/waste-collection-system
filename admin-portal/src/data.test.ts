import { describe, expect, it } from 'vitest';
import { filterRows, seed, toCSV } from './data';
describe('record filtering', () => {
  it('combines search, ward and status without mutating data', () => {
    expect(filterRows(seed.reports, '  OVERFLOWING ', 'Ward B', 'Open').map(r => r.id)).toEqual(['R-1041']);
    expect(seed.reports).toHaveLength(3);
    expect(filterRows(seed.reports, '', 'Ward A', 'Open')).toEqual([]);
  });
});
describe('CSV export', () => {
  it('quotes commas, line breaks and double quotes', () => {
    expect(toCSV(['Name'], [['A, B'], ['A "B"'], ['A\nB']])).toBe('"Name"\r\n"A, B"\r\n"A ""B"""\r\n"A\nB"');
  });
  it('neutralizes spreadsheet formulas from editable fields', () => {
    expect(toCSV(['Name'], [['=SUM(1,2)']])).toContain('"\'=SUM(1,2)"');
  });
});
