import assert from "node:assert/strict";
import { test } from "node:test";
import type { Direction } from "./api.ts";
import { countsAsPresent, isCorrection, latestBySubject, shouldRecord } from "./marks.ts";

test("re-tapping the same state writes nothing", () => {
  assert.equal(shouldRecord("PRESENT", "PRESENT"), false);
  assert.equal(shouldRecord(undefined, "PRESENT"), true);
  assert.equal(shouldRecord("PRESENT", "ABSENT"), true);
});

test("only a changed mark is an override", () => {
  // First mark of the day is not a correction — there is nothing to correct.
  assert.equal(isCorrection(undefined, "PRESENT"), false);
  assert.equal(isCorrection("PRESENT", "ABSENT"), true);
  assert.equal(isCorrection("PRESENT", "PRESENT"), false);
});

test("latestBySubject keeps the newest row, not the last one seen", () => {
  // Feed order is effective_time desc, so index 0 is the newest.
  const events = [
    { subject_id: "a", direction: "ABSENT" as Direction },
    { subject_id: "a", direction: "PRESENT" as Direction },
    { subject_id: "b", direction: "PRESENT" as Direction },
  ];
  const latest = latestBySubject(events);
  assert.equal(latest.get("a"), "ABSENT");
  assert.equal(latest.get("b"), "PRESENT");
  assert.equal(latest.size, 2);
});

test("latestBySubject on an empty feed is empty", () => {
  assert.equal(latestBySubject([]).size, 0);
});

test("a PIN check-in counts as present", () => {
  assert.equal(countsAsPresent("IN"), true);
  assert.equal(countsAsPresent("PRESENT"), true);
  assert.equal(countsAsPresent("ABSENT"), false);
  assert.equal(countsAsPresent(undefined), false);
});
