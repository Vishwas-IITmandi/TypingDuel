"use client";

import { useSession } from "@clerk/nextjs";
import { DoorOpen, Keyboard, Swords, UsersRound } from "lucide-react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useEffect, useState } from "react";
import { parsePreset, type RoomView } from "@duel/wire";
import { Account } from "@/account/account";
import { Shell } from "@/components/ui/shell";
import { IconButton } from "@/components/ui/controls";
import { TestSettings, type TestOptions } from "@/components/ui/test-settings";
import { label } from "@/duel/challenge";
import { useDuel } from "@/duel/provider";
import { lists, useRead, type Session } from "@/social/api";
import { ReadStatus, Refresh } from "@/social/status";
import social from "@/social/social.module.css";
import { clearEntry, pendingCode, readCode, rememberEntry } from "./entry";
import { Leave, Race, Results, Roster } from "./round";
import styles from "./rooms.module.css";

export function SignInForRoom() {
  const router = useRouter();
  useEffect(() => {
    rememberEntry();
    router.replace("/sign-in");
  }, [router]);
  return <main role="status">Opening sign-in…</main>;
}

function Entry({ initial }: { initial: string }) {
  const { connection, status, game } = useDuel();
  const [value, setValue] = useState(initial);
  const [invalid, setInvalid] = useState(false);
  const online = status === "online";
  if (game) return <Link href="/duel">Return to your duel to finish playing</Link>;
  return (
    <section className={styles.entry}>
      <h1>private rooms</h1>
      <p>Race with 2–6 players. Share a code or invite friends.</p>
      <form className={social.search} onSubmit={event => {
        event.preventDefault();
        const code = readCode(value);
        setInvalid(!code);
        if (code && online) connection.send({ type: "joinRoom", code });
      }}>
        <input aria-label="Room code or link" placeholder="Room code or link" autoComplete="off"
          autoCapitalize="none" spellCheck={false} value={value} aria-invalid={invalid}
          onChange={e => { setValue(e.target.value); setInvalid(false); }} />
        <button className={social.primary} disabled={!online || !value.trim()}>Join</button>
      </form>
      {invalid && <p role="alert">Enter a 16-character code or a TypingDuel room link.</p>}
      <div className={social.actions}>
        <button className={social.action} disabled={!online} onClick={() => connection.send({ type: "createRoom" })}>
          Create room
        </button>
        {value && <button className={social.action}
          onClick={() => { clearEntry(); setValue(""); setInvalid(false); }}>Cancel</button>}
      </div>
    </section>
  );
}

function Settings({ room }: { room: RoomView }) {
  const { connection, status } = useDuel();
  const [open, setOpen] = useState(false);
  const { preset, revision, id } = room;
  const options: TestOptions = preset.mode === "TIME"
    ? { mode: "time", time: preset.target, words: 25 }
    : { mode: "words", time: 30, words: preset.target };
  if (room.host !== room.tag || status !== "online") return <span>{label(preset)}</span>;
  return <TestSettings options={options} open={open} onOpenChange={setOpen}
    onChange={next => connection.send({ type: "roomPreset", revision, id,
      preset: parsePreset({ mode: next.mode.toUpperCase(), target: next[next.mode] }) })} />;
}

function Share({ room, session }: { room: RoomView; session: Session }) {
  const { connection, sent, status } = useDuel();
  const { state, load } = useRead(session, "/api/friends", lists);
  const [message, setMessage] = useState("");
  const friends = state?.data?.friends.filter(f => !room.members.some(m => m.tag === f.tag));
  async function copy(link: boolean) {
    const value = link ? location.origin + "/rooms#join=" + room.code : room.code;
    try {
      await navigator.clipboard.writeText(value);
      setMessage(link ? "Link copied" : "Code copied");
    } catch { setMessage("Copy manually — " + value); }
  }
  return (
    <section className={styles.share}>
      <h2>room code</h2>
      <code>{room.code}</code>
      <div className={social.actions}>
        <button className={social.action} onClick={() => copy(false)}>Copy code</button>
        <button className={social.action} onClick={() => copy(true)}>Copy link</button>
      </div>
      <p role="status">{message}</p>
      <div className={styles.line}><h2>invite friends</h2><Refresh load={load} /></div>
      {!friends ? <ReadStatus error={state?.error} load={load} /> : friends.length ?
        <ul className={styles.friends} aria-label="Friends to invite" tabIndex={0}>
          {friends.map(({ tag }) => {
            const pending = sent?.find(invite => invite.tag === tag);
            return <li key={tag} className={styles.line}><span>@{tag}</span>
              <button className={social.action} disabled={status !== "online"}
                onClick={() => connection.send(pending ? { type: "cancel", id: pending.id }
                  : { type: "roomInvite", id: room.id, tag })}>{pending ? "Cancel" : "Invite"}</button>
            </li>;
          })}
        </ul> : <p>No more friends to invite. Anyone with the code can request a seat.</p>}
    </section>
  );
}

function Lobby({ room, session }: { room: RoomView; session: Session }) {
  const { status, connection } = useDuel();
  const { members, host, tag, id, revision } = room;
  const ready = members.find(m => m.tag === tag)?.ready;
  const reason = members.length < 2 ? "Invite at least one more player."
    : members.some(m => m.reservedUntil) ? "Waiting for players to reconnect."
    : members.some(m => m.tag !== host && !m.ready) ? "Waiting for everyone to ready up." : null;
  return <div className={styles.lobby}>
    <section className={styles.stack}>
      <h1>round {room.round} · {label(room.preset)}</h1>
      <Roster room={room} />
      <p role="status">{reason ?? (host === tag ? "Everyone’s ready." : "Waiting for the host to start.")}</p>
      <div className={social.actions}>
        {tag === host ? <button className={social.primary}
          disabled={status !== "online" || !!reason}
          onClick={() => connection.send({ type: "roomStart", id, revision })}>Start</button>
          : <button className={social.primary} disabled={status !== "online"} aria-pressed={ready}
            onClick={() => connection.send({ type: "roomReady", ready: !ready, id, revision })}>
            {ready ? "Not ready" : "Ready"}</button>}
        <Leave room={room} />
      </div>
    </section>
    <Share room={room} session={session} />
  </div>;
}

export function Rooms() {
  const router = useRouter();
  const { session } = useSession();
  const { status, room, notice } = useDuel();
  const [entry, setEntry] = useState("");
  const seated = !!room;
  useEffect(() => {
    const capture = () => {
      if (location.hash) rememberEntry();
      if (status === "setup") {
        rememberEntry();
        router.replace("/onboarding");
      } else if (seated || (status === "online" && !pendingCode())) clearEntry();
      setEntry(pendingCode());
    };
    capture();
    window.addEventListener("hashchange", capture);
    return () => window.removeEventListener("hashchange", capture);
  }, [router, status, seated]);

  const racing = !!room?.race;
  const feedback = status === "duplicate" ? "Another tab controls play. Close it to play here."
    : status !== "online" ? "Connecting…" : notice;
  return <Shell focused={racing} highContrast={false} results={!!room?.standings}
    navigation={<>
      <IconButton icon={Keyboard} label="Back to practice" onClick={() => router.push("/")} />
      <IconButton icon={Swords} label="Duel" onClick={() => router.push("/duel")} />
      <IconButton icon={DoorOpen} label="Rooms" aria-pressed disabled />
    </>}
    account={<>
      <IconButton icon={UsersRound} label="Friends" onClick={() => router.push("/friends")} />
      <Account />
    </>}
    controls={room && !racing && !room.standings && <Settings room={room} />}
    footer={!racing && <Link className={social.back} href="/">Back to practice</Link>}>
    {!room ? <Entry key={entry} initial={entry} /> : room.race ? <Race key={room.race.id} room={room} />
      : room.standings ? <Results room={room} /> : session && <Lobby session={session} room={room} />}
    {feedback && <p className={styles.feedback} role="status">{feedback}</p>}
  </Shell>;
}
