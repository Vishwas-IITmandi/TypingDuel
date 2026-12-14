import { Clock, Type } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { OptionGroup } from "@/components/ui/controls";
import { Actions } from "./actions";
import { profileResponse, useRead, type Session, type Profile } from "./api";
import { ReadStatus, Refresh } from "./status";
import styles from "./social.module.css";

const captions = {
  self: "my profile", friend: "friends", incoming: "friend request received",
  outgoing: "friend request sent", none: "player", blocked: "blocked",
};

const categories = [
  { value: "solo", label: "solo" },
  { value: "duel", label: "duels" },
  { value: "room", label: "rooms" },
] as const;

function display(metric: number | null, unit = "") {
  return metric === null ? "—" : Number(metric.toFixed(1)) + unit;
}

function recordText({ wins, losses, draws }: { wins: number; losses: number; draws: number }) {
  return [
    wins + (wins === 1 ? " win" : " wins"),
    losses + (losses === 1 ? " loss" : " losses"),
    draws + (draws === 1 ? " draw" : " draws"),
  ].join(" · ");
}

function Statistics({ stats, owner }: { stats: NonNullable<Profile["stats"]>; owner: boolean }) {
  const [tab, setTab] = useState<"solo" | "duel" | "room">("solo");
  const summary = stats[tab];
  const bests = stats.bests.filter(row => row.category === tab.toUpperCase());
  const record = stats.headToHead;
  return (
    <>
      <div className={styles.tabs}>
        <OptionGroup label="Statistics by category" options={categories} value={tab} onChange={setTab} />
      </div>
      <dl className={styles.metrics}>
        <div><dt>tests played</dt><dd>{summary.plays}</dd></div>
        <div><dt>avg wpm</dt><dd>{display(summary.averageWpm)}</dd></div>
        <div><dt>accuracy</dt><dd>{display(summary.averageAccuracy, "%")}</dd></div>
      </dl>
      {tab === "duel" && (
        <div className={styles.record}>
          <p>{recordText(stats.duel)}</p>
          {record && <p>Your head-to-head · {recordText(record)}</p>}
        </div>
      )}
      {tab === "room" && <p>Wins {stats.room.wins} · unfinished {stats.room.dnf}</p>}
      <section className={styles.bests}>
        <h2>personal bests</h2>
        {bests.length === 0 ? (
          <p>No personal bests yet.{owner && tab === "solo" && <> <Link href="/">Start a test</Link></>}</p>
        ) : (
          <div className={styles.presets}>
            {(["TIME", "WORDS"] as const).map(mode => (
              <section key={mode}>
                <h3>{mode === "TIME" ? <><Clock />time</> : <><Type />words</>}</h3>
                {(mode === "TIME" ? [15, 30, 60] : [10, 25, 50]).map(target => {
                  const best = bests.find(row => row.mode === mode && row.target === target);
                  return (
                    <div className={styles.score} key={target}>
                      <span>{target}{mode === "TIME" ? "s" : ""}</span>
                      {best ? <><strong>{display(best.netWpm, " wpm")}</strong>
                        <span>{display(best.accuracy, "%")}</span></> : <span>—</span>}
                    </div>
                  );
                })}
              </section>
            ))}
          </div>
        )}
        {tab === "solo" && <p className={styles.note}>Solo scores are calculated locally. Retries count toward averages and can’t set personal bests.</p>}
      </section>
    </>
  );
}

export function PlayerProfile({ session, tag }: { session: Session; tag?: string }) {
  const path = tag ? "/api/profile/" + tag : "/api/profile";
  const { state, load } = useRead(session, path, profileResponse);
  if (!state?.data) return <ReadStatus error={state?.error} load={load} />;
  const { player, relationship, stats } = state.data;
  return (
    <>
      <div className={styles.heading}>
        <span role="status">{captions[relationship]}</span>
        <Refresh load={load} />
      </div>
      <div className={styles.row}>
        <div className={styles.person}>
          <span className={styles.avatar} aria-hidden>{player.displayName[0]}</span>
          <div>
            <h1>{player.displayName === player.tag ? "@" + player.tag : player.displayName}</h1>
            {player.displayName !== player.tag && <p>@{player.tag}</p>}
          </div>
        </div>
        <Actions session={session} tag={player.tag} relationship={relationship} load={load} />
      </div>
      {stats ? <Statistics stats={stats} owner={relationship === "self"} />
        : <p>Player statistics are shared with friends only.</p>}
    </>
  );
}
