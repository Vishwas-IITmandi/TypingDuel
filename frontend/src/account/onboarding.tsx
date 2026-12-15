"use client";

import { useClerk, useSession } from "@clerk/nextjs";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { CurrentPlayer } from "./account";
import { playerRequest, username } from "./player";
import styles from "./account.module.css";
import { afterSetup } from "@/rooms/entry";

function ReturnHome() {
  const router = useRouter();
  useEffect(() => { router.replace(afterSetup()); }, [router]);
  return <p role="status">Returning to practice…</p>;
}

function Claim({ session }: { session: NonNullable<ReturnType<typeof useSession>["session"]> }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const router = useRouter();
  const parsed = username.safeParse(value);
  useEffect(() => () => pending.current?.abort(), []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!parsed.success) {
      setError("Check the length and characters in your username.");
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setSaving(true);
    setError("");
    try {
      const result = await playerRequest(await session.getToken(), controller.signal, parsed.data);
      if (controller.signal.aborted) return;
      if ("player" in result || result.error === "already_onboarded") {
        router.replace(afterSetup());
        return;
      }
      if (result.error === "username_taken") setError("That username is taken. Try another.");
      else if (result.error === "unauthorized") setError("Your session expired. Sign out and sign in again.");
      else setError("Couldn’t save your username. Try again.");
    } catch {
      if (controller.signal.aborted) return;
      setError("Couldn’t reach MonkeyDuel. Try again.");
    }
    setSaving(false);
  }

  return (
    <form onSubmit={submit} className={styles.form}>
      <h1>Choose your username</h1>
      <p>Friends will use this name to find you.</p>
      <label htmlFor="username">Username</label>
      <div className={styles.field}>
        <span aria-hidden>@</span>
        <input id="username" name="username" autoFocus autoCapitalize="none" autoComplete="off"
          autoCorrect="off" spellCheck={false} aria-describedby="rules feedback" aria-invalid={!!error}
          value={value} readOnly={saving}
          onChange={event => {
            setValue(event.target.value.replace(/^@(?!@)/, ""));
            setError("");
          }} />
      </div>
      <p id="rules">Use 3–20 letters (a–z), numbers or underscores. Names are saved in lowercase.</p>
      <div id="feedback" aria-live="polite" className={styles.feedback}>
        {error ? <span role="alert">{error}</span> : parsed.success && "@" + parsed.data}
      </div>
      <button className={styles.primary} disabled={saving}>
        {saving ? "Saving…" : "Claim username"}
      </button>
    </form>
  );
}

export function Onboarding() {
  const { signOut } = useClerk();
  return (
    <CurrentPlayer fallback={<Link href="/sign-in">Sign in to continue</Link>}>
      {(state, session, retry) => {
        if (state.status === "ready" && state.player) return <ReturnHome />;
        return (
          <section className={styles.panel}>
            {state.status === "loading" && <p role="status">Checking account…</p>}
            {state.status === "error" && <>
              <p role="alert">Couldn’t load your player profile.</p>
              <button className={styles.primary} onClick={retry}>Try again</button>
            </>}
            {state.status === "ready" && <Claim session={session} />}
            <button className={styles.secondary} onClick={() => void signOut({ redirectUrl: "/" })}>
              Sign out
            </button>
          </section>
        );
      }}
    </CurrentPlayer>
  );
}
