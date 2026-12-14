import { edit } from "./input.js";
import type { Performance } from "../games.js";

export class Racer {
  id: string;
  tag: string;
  ready = false;
  seq = 0;
  typed = [""];
  elapsed: number | null = null;
  grace = Infinity;
  private mistakes = 0;
  private attempts = 0;
  private buckets: number[] = [];

  constructor(id: string, tag: string) {
    this.id = id;
    this.tag = tag;
  }

  get progress() {
    return { index: this.typed.length - 1, offset: this.typed.at(-1)!.length, elapsed: this.elapsed };
  }

  press(words: string[], fixed: boolean, key: string, elapsed: number) {
    this.seq++;
    const next = edit(words, this.typed, key, fixed);
    this.typed = next.typed;
    if (next.attempt) {
      this.attempts++;
      const second = Math.floor(elapsed / 1000);
      this.buckets[second] = (this.buckets[second] ?? 0) + 1;
      if (next.mistake) this.mistakes++;
    }
    if (next.done) this.elapsed = Math.max(1, elapsed);
  }

  private consistency(elapsedMs: number) {
    if (!this.attempts) return 0;
    const seconds = elapsedMs / 1000;
    const mean = this.attempts / seconds;
    let variance = 0;
    for (let i = 0; i < seconds; i++) {
      const last = seconds - i < 1.5;
      const duration = last ? seconds - i : 1;
      const attempts = (this.buckets[i] ?? 0) + (last ? (this.buckets[i + 1] ?? 0) : 0);
      variance += duration * (attempts / duration - mean) ** 2;
      if (last) break;
    }
    return Math.max(0, 1 - Math.sqrt(variance / seconds) / mean) * 100;
  }

  result(words: string[], forfeited?: string): Performance {
    const userId = this.id;
    if (this.elapsed === null) return { userId, completion:
      !forfeited ? "DNF" : forfeited === userId ? "FORFEIT" : "ENDED_EARLY" };
    const elapsedMs = this.elapsed;
    let earned = 0, incorrect = 0, extra = 0, missed = 0;
    let correct = this.typed.length - 1;
    this.typed.forEach((value, i) => {
      const word = words[i];
      const submitted = i + 1 < this.typed.length;
      if (value === word) earned += word.length + Number(submitted);
      if (submitted) missed += Math.max(0, word.length - value.length);
      for (let j = 0; j < value.length; j++) {
        if (j >= word.length) extra++;
        else if (word[j] === value[j]) correct++;
        else incorrect++;
      }
    });
    return { userId, completion: "COMPLETED", score: {
      elapsedMs, correct, incorrect, extra, missed, netWpm: earned * 12000 / elapsedMs,
      rawWpm: (correct + incorrect + extra) * 12000 / elapsedMs, consistency: this.consistency(elapsedMs),
      attempts: this.attempts, mistakes: this.mistakes,
    } };
  }
}
