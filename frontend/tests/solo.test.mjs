import { test } from "node:test";
import assert from "node:assert/strict";
import { createRun, results, update } from "../src/solo/engine.ts";

const timed = { mode: "time", time: 15, words: 10 };
const fixed = { ...timed, mode: "words" };

function type(run, text, start = 0, delay = 100) {
  return [...text].reduce((r, key, i) => update(r, start + i * delay, key), run);
}

test("practice text is repeatable, extends on demand and resets cleanly", () => {
  const initial = createRun(timed, 42);
  const run = type(initial, "a ".repeat(45));
  assert.ok(run.words.length > initial.words.length);
  assert.deepEqual(run.words.slice(0, initial.words.length), initial.words);
  assert.deepEqual(createRun(timed, 42), initial);
  assert.notDeepEqual(createRun(timed, 43).words, initial.words);
  for (const words of [10, 25, 50]) {
    assert.equal(createRun({ ...fixed, words }, 42).words.length, words);
  }
});

test("only typing starts the timer and the deadline excludes late keys", () => {
  for (const time of [15, 30, 60]) {
    let r = createRun({ ...timed, time }, 1);
    for (const key of [" ", "Backspace", "Tab", "Enter"]) r = update(r, 100, key);
    assert.equal(r.start, null);
    r = type(r, r.words[0] + " ", 500);
    const end = update(r, 500 + time * 1000, "x");
    assert.equal(end.samples.length, time);
    assert.equal(end.finished, true);
    assert.equal(end.typed[1], "");
    assert.equal(results(end).wpm, (r.words[0].length + 1) * 12 / time);
    assert.equal(results(end).consistency, 0);
    assert.equal(update(end, 99999, "a"), end);
  }
});

test("fixed words finish on the last correct letter even at a second boundary", () => {
  const r = type({ ...createRun(fixed, 1), words: ["to", "go"] }, "to go", 0, 250);
  assert.equal(r.samples.length, 1);
  assert.deepEqual(results(r), {
    wpm: 60, raw: 60, accuracy: 100, consistency: 100, seconds: 1,
    chars: { correct: 5, incorrect: 0, extra: 0, missed: 0 },
  });
});

test("corrections across spaces restore WPM but retain mistake history", () => {
  let r = type({ ...createRun(fixed, 1), words: ["to", "go"] }, "tx ");
  r = update(update(r, 300, "Backspace"), 400, "Backspace");
  r = type(r, "o go", 500, 500);
  assert.equal(results(r).wpm, 30);
  assert.equal(results(r).raw, 30);
  assert.equal(results(r).accuracy, 500 / 7);
  assert.deepEqual(r.samples.map(s => s.errors), [2, 0]);
  assert.equal(results(r).chars.incorrect, 0);
});

test("missed, incorrect and extra characters survive final submission", () => {
  let r = type({ ...createRun(fixed, 1), words: ["cat", "sun"] }, "cxte s");
  assert.equal(r.finished, false);
  r = update(r, 1500, " ");
  assert.deepEqual(results(r).chars, { correct: 4, incorrect: 1, extra: 1, missed: 2 });
  assert.equal(results(r).wpm, 0);
  assert.equal(results(r).raw, 48);
  assert.ok(Number.isFinite(results(r).consistency));
});

test("timed incomplete text is not missed and raw counts partial words", () => {
  const r = update(type({ ...createRun(timed, 1), words: ["apple"] }, "ap"), 16000);
  assert.equal(results(r).chars.missed, 0);
  assert.equal(results(r).raw, 1.6);
  assert.equal(results(r).wpm, 0);
  assert.equal(results(r).seconds, 15);
});

test("finishing just after a second boundary does not create a false speed burst", () => {
  const run = type({ ...createRun(fixed, 1), words: ["to", "go"] }, "to go", 0, 250.25);
  assert.equal(run.elapsed, 1001);
  assert.equal(results(run).consistency, 100);
});
