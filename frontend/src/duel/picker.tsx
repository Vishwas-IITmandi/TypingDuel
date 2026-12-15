import Link from "next/link";
import { useEffect } from "react";
import type { TestOptions } from "@/components/ui/test-settings";
import { lists, useRead, type Session } from "@/social/api";
import { ReadStatus, Refresh } from "@/social/status";
import social from "@/social/social.module.css";
import { label, Waiting } from "./challenge";
import { useDuel } from "./provider";
import { parsePreset } from "@duel/wire";
import styles from "./duel.module.css";

export function Picker({ session, options }: { session: Session; options: TestOptions }) {
  const { state, load } = useRead(session, "/api/friends", lists);
  const { status, outgoing, connection, notice, room } = useDuel();
  const preset = outgoing?.preset ?? parsePreset({ mode: options.mode.toUpperCase(), target: options[options.mode] });

  useEffect(() => {
    if (!outgoing) return;
    function cancel(event: KeyboardEvent) {
      if (outgoing && event.key === "Escape") connection.send({ type: "cancel", id: outgoing.id });
    }
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, [connection, outgoing]);

  if (room) return <p className={styles.panel}><Link href="/rooms">Return to your room</Link>Leave your room to challenge a friend.</p>;
  return (
    <div className={styles.stage}>
      <div inert={!!outgoing} className={outgoing ? styles.dim : undefined}>
        <div className={styles.panel}>
          <div className={styles.title}>
            <h1>challenge a friend</h1>
            <p><span>{label(preset)}</span> <Refresh load={load} /></p>
          </div>
          <p role="status">{status === "duplicate" ? "Duel is open in another tab. Close it to play here."
            : status === "connecting" ? "Connecting…" : notice}</p>
          {!state?.data ? <ReadStatus error={state?.error} load={load} /> :
            state.data.friends.length === 0 ? <p><Link href="/friends">Add friends</Link> to start a duel.</p> : (
              <ul className={styles.list} tabIndex={0} aria-label="Friends to challenge">
                {state.data.friends.map(({ tag }) => (
                  <li key={tag}>
                    <span>@{tag}</span>
                    <button type="button" className={social.action} disabled={status !== "online"}
                      onClick={() => connection.send({ type: "challenge", tag, preset })}>Challenge</button>
                  </li>
                ))}
              </ul>
            )}
        </div>
      </div>
      {outgoing && <Waiting invite={outgoing} />}
    </div>
  );
}
