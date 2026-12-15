"use client";

import { useSession } from "@clerk/nextjs";
import { DoorOpen, Keyboard, Swords, UsersRound } from "lucide-react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { GameView, Result } from "@duel/wire";
import { Account } from "@/account/account";
import { IconButton } from "@/components/ui/controls";
import { Shell } from "@/components/ui/shell";
import { TestSettings, type TestOptions } from "@/components/ui/test-settings";
import { Passage, TypingInput, useViewport } from "@/components/ui/passage";
import { Progress, TypingArea } from "@/components/ui/typing";
import solo from "@/solo/solo.module.css";
import social from "@/social/social.module.css";
import { Picker } from "./picker";
import { useDuel } from "./provider";
import { label, useClock } from "./challenge";
import styles from "./duel.module.css";

function seconds(ms: number) { return (ms / 1000).toFixed(3) + "s"; }

function Race({ game }: { game: GameView }) {
  const { connection, offset, status } = useDuel();
  const { id, phase, typed, words, progress, elapsed, preset } = game;
  const now = useClock(offset);
  const input = useRef<HTMLInputElement>(null);
  const viewport = useViewport(typed, elapsed !== null);
  const online = status === "online";
  const active = phase === "ACTIVE";
  const fixed = preset.mode === "WORDS";
  const remaining = Math.max(0, Math.ceil(((active ? game.deadline : game.start) ?? now) / 1000 - now / 1000));
  useEffect(() => {
    if (phase === "WAITING" && online) connection.send({ type: "ready", id });
    input.current?.focus({ preventScroll: true });
  }, [phase, id, connection, online]);
  function position(index: number, time: number | null) {
    if (time !== null) return seconds(time);
    return fixed ? index + "/" + preset.target : index + " words";
  }
  const overlay = !online ? "Reconnecting…" : phase === "WAITING" ? "Waiting for both players…"
    : !active ? <span className={styles.count}>{remaining || "Go"}</span>
    : elapsed !== null ? "Finished in " + seconds(elapsed) + " · Waiting for opponent" : null;
  return (
    <>
      <div className={styles.roster}>
        <span className={styles.gold}>@{game.tag} · {position(typed.length - 1, elapsed)}</span>
        <span className={styles.rival}>@{game.rival} · {position(progress.index, progress.elapsed)}</span>
      </div>
      <TypingArea viewportRef={viewport}
        heading={active ? <Progress>{remaining}s</Progress> : label(preset)}
        overlay={overlay && <div role="status">{overlay}</div>}
        input={<TypingInput ref={input} className={solo.input} label="Duel typing" press={connection.press} />}
        action={elapsed === null && <button className={social.action} disabled={!online}
          onClick={() => connection.send({ type: "quit", id })}>{active ? "Forfeit" : "Cancel duel"}</button>}>
        <Passage words={words} typed={typed} rival={progress} />
      </TypingArea>
    </>
  );
}

const completion = { DNF: "Did not finish", FORFEIT: "Forfeited", ENDED_EARLY: "Ended early", COMPLETED: "" };

function Results({ result }: { result: Result }) {
  const { connection, status, notice } = useDuel();
  const { me, rival, duration, preset } = result;
  const title = me.outcome ? { WIN: "Victory", LOSS: "Defeat", DRAW: "Draw" }[me.outcome] : "No finish";
  return (
    <div className={styles.results}>
      <div>
        <h1>{title}</h1>
        <p>{label(preset)} · {seconds(duration)} elapsed</p>
      </div>
      {[me, rival].map(player => (
        <section key={player.tag}>
          <Link href={player === me ? "/profile" : "/profile/" + player.tag}
            className={player === me ? styles.gold : styles.rival}>@{player.tag}</Link>
          {player.wpm === null ? <p className={styles.score}>{completion[player.completion]}</p> :
            <dl className={styles.score}>
              <div><dt>wpm</dt><dd>{Number(player.wpm.toFixed(2))}</dd></div>
              <div><dt>accuracy</dt><dd>{Number(player.accuracy!.toFixed(2))}%</dd></div>
              <div><dt>time</dt><dd>{seconds(player.elapsed!)}</dd></div>
            </dl>}
        </section>
      ))}
      <div className={styles.actions}>
        <button className={social.primary} disabled={status !== "online"}
          onClick={() => connection.send({ type: "rematch", id: result.id })}>Rematch</button>
        <button className={social.action} onClick={connection.dismiss}>Back to friends list</button>
      </div>
      {notice && <p role="status">{notice}</p>}
    </div>
  );
}

export function Duel() {
  const router = useRouter();
  const { session } = useSession();
  const { connection, outgoing, game, result } = useDuel();
  const [options, setOptions] = useState<TestOptions>({ mode: "time", time: 30, words: 25 });
  const [open, setOpen] = useState(false);
  return (
    <Shell focused={!!game} highContrast={false} page={!game && !result && !outgoing} results={!!result}
      navigation={<>
        <IconButton icon={Keyboard} label="Back to practice" onClick={() => router.push("/")} />
        <IconButton icon={Swords} label="Duel" aria-pressed disabled />
        <IconButton icon={DoorOpen} label="Rooms" onClick={() => router.push("/rooms")} />
      </>}
      account={<>
        <IconButton icon={UsersRound} label="Friends" onClick={() => router.push("/friends")} />
        <Account />
      </>}
      controls={!game && !result &&
        <div className={outgoing ? styles.dim : undefined} inert={!!outgoing}>
          <TestSettings options={options} onChange={setOptions} open={open && !outgoing} onOpenChange={setOpen} />
        </div>}
      footer={outgoing ? <button className={styles.back}
        onClick={() => connection.send({ type: "cancel", id: outgoing.id })}>Back</button>
        : !game && <Link href="/" className={styles.back}>Back to practice</Link>}>
      {game ? <Race game={game} key={game.id} /> : result ? <Results result={result} />
        : session ? <Picker session={session} key={session.id} options={options} /> : <p role="status">Connecting…</p>}
    </Shell>
  );
}
