import type { TestOptions } from "@/components/ui/test-settings";

import { passage } from "../../../backend/src/duel/passage.ts";

export type Run = {
  seed: number;
  options: TestOptions;
  words: string[];
  typed: string[];
  start: number | null;
  elapsed: number;
  finished: boolean;
  attempts: number;
  mistakes: number;
  samples: Sample[];
};

type Sample = {
  seconds: number;
  wpm: number;
  raw: number;
  errors: number;
  attempts: number;
  mistakes: number;
};

export function createRun(options: TestOptions, seed: number): Run {
  return {
    seed, options, words: passage(seed, options.mode === "words" ? options.words : 80),
    typed: [""], start: null, elapsed: 0, finished: false,
    attempts: 0, mistakes: 0, samples: [],
  };
}

function speed(run: Run, seconds: number) {
  let earned = 0;
  let raw = run.typed.length - 1;
  run.typed.forEach((word, i) => {
    raw += word.length;
    if (word === run.words[i]) {
      earned += word.length + Number(i < run.typed.length - 1);
    }
  });
  return { wpm: earned * 12 / seconds, raw: raw * 12 / seconds };
}

function sample(run: Run, seconds: number) {
  const { attempts, mistakes, samples } = run;
  samples.push({
    seconds, ...speed(run, seconds), attempts, mistakes,
    errors: mistakes - (samples.at(-1)?.mistakes ?? 0),
  });
}

// Fill missing seconds even if the browser deferred timer callbacks in another tab.
function advance(run: Run, now: number) {
  if (run.start === null) return;
  const limit = run.options.mode === "time" ? run.options.time * 1000 : Infinity;
  run.elapsed = Math.min(limit, Math.max(run.elapsed, now - run.start));
  while ((run.samples.length + 1) * 1000 <= run.elapsed) {
    sample(run, run.samples.length + 1);
  }
  run.finished = run.elapsed >= limit;
}

export function update(previous: Run, now: number, key?: string): Run {
  if (previous.finished) return previous;
  const run = { ...previous, samples: [...previous.samples] };
  advance(run, now);
  if (!key || run.finished) return run;

  const index = run.typed.length - 1;
  const word = run.typed[index];
  const target = run.words[index];
  if (key === "Backspace") {
    if (word) run.typed = [...run.typed.slice(0, index), word.slice(0, -1)];
    else if (index > 0) run.typed = run.typed.slice(0, index);
    return run;
  }

  const space = key === " ";
  if (!/^[ -~]$/.test(key) || (space && !word)) return run;
  run.start ??= now;
  run.attempts++;
  if (space ? word !== target : key !== target[word.length]) run.mistakes++;

  if (!space) run.typed = [...run.typed.slice(0, index), word + key];
  if (run.options.mode === "words" && index === run.words.length - 1 &&
      (space || run.typed[index] === target)) {
    run.finished = true;
    // A word test can end exactly at a sample boundary.
    if (run.samples.at(-1)?.seconds === run.elapsed / 1000) run.samples.pop();
    sample(run, Math.max(1, run.elapsed) / 1000);
  } else if (space) {
    run.typed = [...run.typed, ""];
    if (run.words.length - run.typed.length < 50 && run.options.mode === "time") {
      run.words = passage(run.seed, run.words.length + 80);
    }
  }
  return run;
}

// Weighted coefficient of variation of typing pace, including idle time.
function consistency(samples: Sample[]) {
  const last = samples.at(-1)!;
  const mean = last.attempts / last.seconds;
  if (!mean) return 0;
  let variance = 0;
  samples.forEach((point, i) => {
    // Fold a very short final interval into its neighbor. A single last
    // keystroke a millisecond after a boundary is not a burst of 1,000/s.
    if (last.seconds - point.seconds > 0 && last.seconds - point.seconds < 0.5) return;
    const prior = point.seconds - (samples[i - 1]?.seconds ?? 0) < 0.5
      ? samples[i - 2] : samples[i - 1];
    const duration = point.seconds - (prior?.seconds ?? 0);
    const pace = (point.attempts - (prior?.attempts ?? 0)) / duration;
    variance += duration * (pace - mean) ** 2;
  });
  return Math.max(0, 1 - Math.sqrt(variance / last.seconds) / mean) * 100;
}

export function results(run: Run) {
  const last = run.samples.at(-1);
  if (!last || !run.finished) throw new Error("Test is still in progress");
  const chars = { correct: run.typed.length - 1, incorrect: 0, extra: 0, missed: 0 };
  run.typed.forEach((word, i) => {
    const target = run.words[i];
    for (let j = 0; j < word.length; j++) {
      if (j >= target.length) chars.extra++;
      else if (word[j] === target[j]) chars.correct++;
      else chars.incorrect++;
    }
    if (i < run.typed.length - 1 || run.options.mode === "words") {
      chars.missed += Math.max(0, target.length - word.length);
    }
  });
  return {
    chars, wpm: last.wpm, raw: last.raw, seconds: last.seconds,
    accuracy: 100 * (run.attempts - run.mistakes) / run.attempts,
    consistency: consistency(run.samples),
  };
}
