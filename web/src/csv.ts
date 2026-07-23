/** RFC 4180 CSV reader for bulk subject import.
 *
 * Deliberately not a `split(",")`: a roster exported from a school ERP has
 * names like `Sharma, Ravi` and addresses with embedded newlines, and a naive
 * split silently shifts every column after them.
 */

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let started = false; // distinguishes a real empty last field from a trailing newline

  const endField = () => {
    row.push(field);
    field = "";
    started = false;
  };
  const endRow = () => {
    endField();
    rows.push(row);
    row = [];
  };

  // A UTF-8 BOM would otherwise become part of the first header name.
  const src = text.replace(/^﻿/, "");

  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += c;
      }
      continue;
    }
    if (c === '"' && !started) {
      quoted = true;
      started = true;
    } else if (c === ",") {
      endField();
    } else if (c === "\n") {
      endRow();
    } else if (c === "\r") {
      // CRLF: the \n does the work
    } else {
      field += c;
      started = true;
    }
  }
  if (started || field || row.length) endRow();

  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

/** Maps a parsed grid onto objects keyed by normalised header name.
 *  `External Ref` and `external_ref` are the same column — an admin editing a
 *  spreadsheet by hand should not have to match our casing. */
export function toRecords(rows: string[][]): Record<string, string>[] {
  const [header = [], ...body] = rows;
  const keys = header.map((h) => h.trim().toLowerCase().replace(/[\s-]+/g, "_"));
  return body.map((row) =>
    Object.fromEntries(keys.map((key, i) => [key, (row[i] ?? "").trim()])),
  );
}
