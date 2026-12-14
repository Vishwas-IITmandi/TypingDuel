"use client";

import type { useSession } from "@clerk/nextjs";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { apiRequest, success } from "@/account/player";
import { results, type Run } from "./engine";
import styles from "./report.module.css";

export type Attempt = { id: string; isRetry: boolean; sessionId: string };
type Session = NonNullable<ReturnType<typeof useSession>["session"]>;

const amount = z.int().min(0).max(1_000_000);
export const soloInput = z.strictObject({
  id: z.uuid(), seed: z.int().min(0).max(4294967295), isRetry: z.boolean(),
  mode: z.enum(["TIME", "WORDS"]), target: z.int(),
  elapsedMs: z.int().positive().max(86_400_000),
  netWpm: z.number().min(0).max(100_000), rawWpm: z.number().min(0).max(100_000),
  consistency: z.number().min(0).max(100),
  attempts: amount, mistakes: amount, correct: amount, incorrect: amount, extra: amount, missed: amount,
}).refine(r => r.mode === "TIME"
  ? [15, 30, 60].includes(r.target) && r.elapsedMs === r.target * 1000
  : [10, 25, 50].includes(r.target) && r.attempts >= r.target)
  .refine(r => r.attempts > 0 && r.mistakes <= r.attempts &&
    r.correct + r.incorrect + r.extra <= r.attempts && r.netWpm <= r.rawWpm);

async function save(run: Run, attempt: Attempt, session: Session) {
  const { wpm, raw, seconds, consistency, chars } = results(run);
  const { options, seed, attempts, mistakes } = run;
  const input = soloInput.parse({
    id: attempt.id, isRetry: attempt.isRetry, seed, attempts, mistakes, ...chars,
    mode: options.mode.toUpperCase(), target: options[options.mode],
    netWpm: wpm, rawWpm: raw, elapsedMs: Math.max(1, Math.round(seconds * 1000)), consistency,
  });
  const result = await apiRequest(await session.getToken(), AbortSignal.timeout(10000),
    "/api/solo", success, input);
  if ("ok" in result) return "saved";
  return result.error === "setup_required" ? "setup" : "error";
}

export function SaveResult({ run, attempt, session }: { run: Run; attempt: Attempt; session: Session }) {
  const [state, setState] = useState("saving");
  const pending = useRef<ReturnType<typeof save> | null>(null);
  useEffect(() => {
    if (state !== "saving") return;
    // Let a completed attempt finish saving if the player immediately starts another.
    let current = true;
    pending.current ??= save(run, attempt, session);
    void pending.current.then(status => {
      if (current) setState(status);
    }).catch(() => { if (current) setState("error"); });
    return () => { current = false; };
  }, [attempt, run, session, state]);

  return (
    <p role="status" className={styles.save}>
      {state === "saving" && "Saving result…"}
      {state === "saved" && <>{attempt.isRetry ? "Practice retry saved" : "Result saved"} · <Link href="/profile">View profile</Link></>}
      {state === "setup" && <Link href="/onboarding">Finish setup to save future results</Link>}
      {state === "error" && <>Couldn’t save result. <button onClick={() => {
        pending.current = null;
        setState("saving");
      }}>Retry save</button></>}
    </p>
  );
}
