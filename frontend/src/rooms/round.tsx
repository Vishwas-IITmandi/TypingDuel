import { useEffect, useRef } from "react";
import type { RoomView } from "@duel/wire";
import { Passage, TypingInput, useViewport } from "@/components/ui/passage";
import { Progress, TypingArea } from "@/components/ui/typing";
import { label, useClock } from "@/duel/challenge";
import { useDuel } from "@/duel/provider";
import social from "@/social/social.module.css";
import solo from "@/solo/solo.module.css";
import styles from "./rooms.module.css";

function seconds(value: number) { return (value / 1000).toFixed(3) + "s"; }

export function Leave({ room }: { room: RoomView }) {
  const { status, connection } = useDuel();
  return <button className={social.action} disabled={status !== "online"}
    onClick={() => connection.send({ type: "leaveRoom", id: room.id, revision: room.revision })}>Leave room</button>;
}

export function Roster({ room }: { room: RoomView }) {
  const { members, race, preset } = room;
  return <section className={styles.roster} aria-label="Room roster">
    <h2>players · {members.length}/6</h2>
    <ul>{members.map(({ tag, ready, reservedUntil, progress }) => {
      const mine = room.tag === tag;
      const host = room.host === tag;
      const index = mine && race ? race.typed.length - 1 : progress?.index;
      const state = reservedUntil ? "reconnecting" : progress?.elapsed ? seconds(progress.elapsed)
        : race ? index + (preset.mode === "TIME" ? " words" : "/" + preset.target)
        : host ? "" : ready ? "ready" : "waiting";
      return <li key={tag} data-local={mine}>
        <span aria-hidden className={styles.initial}>{tag[0]}</span>
        <span className={styles.handle}>@{tag}</span>
        {host && <span className={styles.host}>host</span>}
        <span className={styles.state}>{state}</span>
      </li>;
    })}</ul>
    <span className="sr-only" role="status">{members.map(m =>
      "@" + m.tag + (room.host === m.tag ? " host" : "") + (m.reservedUntil ? " reconnecting" :
        m.progress?.elapsed ? " finished" : m.ready ? " ready" : "")).join(", ")}</span>
  </section>;
}

export function Race({ room }: { room: RoomView }) {
  const { connection, status, offset } = useDuel();
  const { typed, words, phase, elapsed, start, deadline } = room.race!;
  const active = phase === "ACTIVE";
  const now = useClock(offset);
  const input = useRef<HTMLInputElement>(null);
  const viewport = useViewport(typed, elapsed !== null);
  useEffect(() => {
    input.current?.focus({ preventScroll: true });
  }, [phase, status]);
  const left = Math.max(0, Math.ceil(((active ? deadline : start) - now) / 1000));
  const overlay = status !== "online" ? "Reconnecting…" : !active
    ? <span className={styles.count}>{left || "Go"}</span>
    : elapsed !== null ? "Finished in " + seconds(elapsed) + " · Waiting for others" : null;
  return <div className={styles.race}>
    <Roster room={room} />
    <TypingArea viewportRef={viewport} heading={active ? <Progress>{left}s</Progress> : label(room.preset)}
      input={<TypingInput ref={input} label="Room typing" className={solo.input} press={connection.press} />}
      overlay={overlay && <div role="status">{overlay}</div>} action={<Leave room={room} />}>
      <Passage words={words} typed={typed} />
    </TypingArea>
  </div>;
}

export function Results({ room }: { room: RoomView }) {
  const { connection, status } = useDuel();
  const { rows, round, preset, id } = room.standings!;
  return <section className={styles.results}>
    <h1>round {round} standings</h1>
    <p>{label(preset)}{rows.every(r => !r.placement) && " · No winner"}</p>
    <table>
      <thead><tr><th>place</th><th>player</th><th>wpm</th><th>accuracy</th><th>time</th></tr></thead>
      <tbody>{rows.map(r => <tr key={r.tag} data-local={room.tag === r.tag}>
        <td>{r.placement ?? "DNF"}</td><td>@{r.tag}</td><td>{r.wpm?.toFixed(2) ?? "–"}</td>
        <td>{r.accuracy === null ? "–" : r.accuracy.toFixed(2) + "%"}</td>
        <td>{r.elapsed === null ? "–" : seconds(r.elapsed)}</td>
      </tr>)}</tbody>
    </table>
    <div className={social.actions}>
      <button className={social.primary} disabled={status !== "online"}
        onClick={() => connection.send({ type: "lobby", id: room.id, gameId: id })}>Back to lobby</button>
      <Leave room={room} />
    </div>
  </section>;
}
