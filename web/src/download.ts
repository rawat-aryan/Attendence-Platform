/** Report export. Takes a plain string grid (row 0 = header) so every caller
 *  builds its rows the same way and the two formats can never drift apart. */

import writeXlsxFile, { type Row } from "write-excel-file/browser";

function save(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** RFC 4180: double the quotes, wrap anything containing a quote, comma or
 *  newline. A subject named `Sharma, R "Bobby"` breaks a naive join. */
const cell = (value: string) =>
  /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;

export function downloadCsv(rows: string[][], filename: string) {
  const csv = rows.map((row) => row.map(cell).join(",")).join("\r\n");
  // The BOM is what makes Excel read the file as UTF-8 instead of latin-1,
  // which otherwise mangles non-ASCII names.
  save(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }), filename);
}

export async function downloadXlsx(rows: string[][], filename: string) {
  const [header, ...body] = rows;
  const sheet: Row[] = [
    header.map((value) => ({ value, type: String, fontWeight: "bold" as const })),
    ...body.map((row) => row.map((value) => ({ value, type: String }))),
  ];
  // The browser build hands back a Blob rather than saving, so both formats
  // go out through the same anchor.
  save(await writeXlsxFile(sheet, { sheet: "Attendance" }).toBlob(), filename);
}
