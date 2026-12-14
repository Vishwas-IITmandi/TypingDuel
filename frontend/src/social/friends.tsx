import { Search, UsersRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { username } from "@/account/player";
import { OptionGroup } from "@/components/ui/controls";
import { Actions } from "./actions";
import { lists, useRead, type Session } from "./api";
import { ReadStatus, Refresh } from "./status";
import styles from "./social.module.css";

const sections = {
  friends: { label: "friends", relationship: "friend", empty: "Find a player by username to send your first request." },
  incoming: { label: "received", relationship: "incoming", empty: "No incoming requests." },
  outgoing: { label: "sent", relationship: "outgoing", empty: "No pending requests sent." },
  blocked: { label: "blocked", relationship: "blocked", empty: "You haven’t blocked anyone." },
} as const;

function FindPlayer() {
  const router = useRouter();
  const [invalid, setInvalid] = useState(false);
  return (
    <form role="search" onSubmit={event => {
      event.preventDefault();
      const tag = username.safeParse(new FormData(event.currentTarget).get("username"));
      if (!tag.success) return setInvalid(true);
      router.push("/profile/" + tag.data);
    }}>
      <div className={styles.search}>
        <Search aria-hidden />
        <input name="username" aria-label="Find player by username" aria-invalid={invalid}
          placeholder="Find by @username" autoComplete="off" autoCapitalize="none"
          spellCheck={false} onChange={() => setInvalid(false)} />
        <button className={styles.primary}>Search</button>
      </div>
      {invalid && <p className={styles.error} role="alert">Enter 3–20 letters, digits or underscores.</p>}
    </form>
  );
}

export function Friends({ session }: { session: Session }) {
  const [tab, setTab] = useState<keyof typeof sections>("friends");
  const { state, load } = useRead(session, "/api/friends", lists);
  const data = state?.data;
  if (!data) return <ReadStatus error={state?.error} load={load} />;
  const section = sections[tab];
  return (
    <>
      <div className={styles.heading}><h1>friends</h1><Refresh load={load} /></div>
      <FindPlayer />
      <div className={styles.tabs}>
        <OptionGroup label="Friend lists" value={tab} onChange={setTab}
          options={(Object.keys(sections) as (keyof typeof sections)[]).map(value => ({
            value, label: sections[value].label + " " + data[value].length,
          }))} />
      </div>
      {data[tab].length === 0 ? (
        <div className={styles.empty}>
          <UsersRound aria-hidden />
          <p>{section.empty}</p>
        </div>
      ) : (
        <ul aria-label={section.label}>
          {data[tab].map(player => (
            <li className={styles.row} key={player.tag}>
              <Link href={"/profile/" + player.tag} className={styles.person}>
                <span className={styles.avatar} aria-hidden>{player.displayName[0]}</span>
                <span>{player.displayName !== player.tag && <strong>{player.displayName}</strong>}@{player.tag}</span>
              </Link>
              <Actions tag={player.tag} relationship={section.relationship} session={session} load={load} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
