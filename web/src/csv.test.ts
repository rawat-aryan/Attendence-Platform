// Run: node --test src/csv.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCsv, toRecords } from "./csv.ts";

test("splits plain rows", () => {
  assert.deepEqual(parseCsv("a,b\n1,2"), [
    ["a", "b"],
    ["1", "2"],
  ]);
});

test("keeps commas, quotes and newlines inside quoted fields", () => {
  const rows = parseCsv('name,note\n"Sharma, Ravi","said ""hi""\nthen left"');
  assert.deepEqual(rows[1], ["Sharma, Ravi", 'said "hi"\nthen left']);
});

test("handles CRLF, a trailing newline and a UTF-8 BOM", () => {
  assert.deepEqual(parseCsv("﻿a,b\r\n1,2\r\n"), [
    ["a", "b"],
    ["1", "2"],
  ]);
});

test("preserves empty cells in the middle and at the end of a row", () => {
  assert.deepEqual(parseCsv("a,b,c\n1,,")[1], ["1", "", ""]);
});

test("normalises header names to snake_case keys", () => {
  const records = toRecords(parseCsv("Display Name,External-Ref\nAsha,E7"));
  assert.deepEqual(records, [{ display_name: "Asha", external_ref: "E7" }]);
});

test("drops blank lines rather than importing empty subjects", () => {
  assert.equal(toRecords(parseCsv("name\nAsha\n\n,\nRavi\n")).length, 2);
});
