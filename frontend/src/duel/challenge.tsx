"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import type { Invitation, Preset } from "@duel/wire";
import { useDuel } from "./provider";
import social from "@/social/social.module.css";
import styles from "./duel.module.css";

export function label(preset: Preset) {
  return preset.target + (preset.mode === "WORDS" ? " words" : " seconds");
}

export function useClock(offset: number) {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(performance.now()), 100);
    return () => window.clearInterval(timer);
  }, []);
  return now + offset;
}

function Countdown({ invite, waiting }: { invite: Invitation; waiting?: boolean }) {
  const { connection, status, offset, notice } = useDuel();
  const now = useClock(offset);
  const seconds = Math.max(0, Math.ceil((invite.expires - now) / 1000));
  if (waiting) return (
    <div className={styles.wait}>
      <p role="status">Waiting for @{invite.tag} to accept</p>
      <time>{seconds}s</time>
    </div>
  );
  if (!seconds) return null;
  return (
    <aside className={styles.toast} aria-label={invite.preset ? "Duel invitation" : "Room invitation"} onMouseDown={e => e.preventDefault()}>
      <p><strong>@{invite.tag}</strong> {invite.preset
        ? <>challenged you · <span>{label(invite.preset)}</span></> : "invited you to a private room"}</p>
      {!invite.preset && notice && <p role="status">{notice}</p>}
      <footer>
        <time>{seconds}s</time>
        <button className={social.primary} disabled={status !== "online"}
          onClick={() => connection.send({ type: "accept", id: invite.id })}>Accept</button>
        <button className={social.action} disabled={status !== "online"}
          onClick={() => connection.send({ type: "reject", id: invite.id })}>Reject</button>
      </footer>
    </aside>
  );
}

export function Notification() {
  const { incoming, game, outgoing, connection, room } = useDuel();
  const path = usePathname();
  const lastPath = useRef(path);
  useEffect(() => {
    if (lastPath.current === "/duel" && path !== "/duel") {
      if (outgoing) connection.send({ type: "cancel", id: outgoing.id });
      if (game) connection.send({ type: "quit", id: game.id });
    }
    lastPath.current = path;
  }, [path, connection, outgoing, game]);
  const visible = incoming && !room && !game && /^\/(?:duel|rooms|friends|profile(?:\/[^/]+)?)?$/.test(path);
  return <>
    <span className="sr-only" role="status">
      {visible && (incoming.preset ? `@${incoming.tag} challenged you to a duel, ${label(incoming.preset)}.`
        : `@${incoming.tag} invited you to a private room.`)}
    </span>
    {visible && <Countdown key={incoming.id} invite={incoming} />}
  </>;
}

export function Waiting({ invite }: { invite: Invitation }) {
  return <Countdown invite={invite} waiting />;
}
