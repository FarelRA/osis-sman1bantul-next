/**
 * Shared CSV download helper. Cells are always quoted, and values that
 * spreadsheet apps would interpret as formulas (leading =, +, -, @, tab,
 * or carriage return) are prefixed with an apostrophe so a registrant
 * supplied name can never execute as a formula in an admin's spreadsheet.
 */
export function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function downloadCsv(filename: string, rows: string[][]): void {
  const csv =
    "\uFEFF" + rows.map((r) => r.map(escapeCsvCell).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  // Defer revocation: some browsers cancel the download if the object
  // URL is revoked synchronously after click().
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
