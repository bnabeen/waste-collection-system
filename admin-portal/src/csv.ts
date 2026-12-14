/** CSV text for an export: every value quoted, spreadsheet formulas neutralized. */
export function toCSV(headers: string[], rows: (string | number)[][]): string {
  const escape = (value: string | number) => {
    const text = String(value);
    // Neutralize spreadsheet formulas in exported user-supplied values.
    return '"' + (/^[=+@\-\t\r]/.test(text) ? "'" + text : text).replaceAll('"', '""') + '"';
  };
  return [headers, ...rows].map(row => row.map(escape).join(',')).join('\r\n');
}
