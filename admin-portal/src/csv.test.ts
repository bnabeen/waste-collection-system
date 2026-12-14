import { describe, expect, it } from 'vitest';
import { toCSV } from './csv';
describe('CSV export', () => {
  it('quotes commas, line breaks and double quotes', () => {
    expect(toCSV(['Name'], [['A, B'], ['A "B"'], ['A\nB']])).toBe('"Name"\r\n"A, B"\r\n"A ""B"""\r\n"A\nB"');
  });
  it('neutralizes spreadsheet formulas from editable fields', () => {
    expect(toCSV(['Name'], [['=SUM(1,2)']])).toContain('"\'=SUM(1,2)"');
  });
});
