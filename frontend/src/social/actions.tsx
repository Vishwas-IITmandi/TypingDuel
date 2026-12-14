import { useState } from "react";
import { apiRequest, success } from "@/account/player";
import { Dialog } from "@/components/ui/dialog";
import { change, type Action, type Profile, type Session } from "./api";
import styles from "./social.module.css";

const labels = {
  request: "Add friend", accept: "Accept", decline: "Decline", cancel: "Cancel request",
  block: "Block", unblock: "Unblock", unfriend: "Remove friend",
};
const choices: Record<Profile["relationship"], Action[]> = {
  none: ["request", "block"], incoming: ["accept", "decline", "block"],
  outgoing: ["cancel", "block"], friend: ["unfriend", "block"], blocked: ["unblock"], self: [],
};

export function Actions({ tag, relationship, session, load }: {
  tag: string; relationship: Profile["relationship"]; session: Session; load: () => Promise<void>;
}) {
  const [confirm, setConfirm] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(action: Action) {
    setConfirm(null);
    setBusy(true);
    setError("");
    try {
      const response = await apiRequest(await session.getToken(), AbortSignal.timeout(10000),
        "/api/friends", success, change.parse({ tag, action }));
      if ("error" in response) {
        setError(response.error === "conflict" ? "That action is no longer available."
          : "Couldn’t update this player. Try again.");
      }
      await load();
    } catch {
      setError("Couldn’t confirm this change. Refresh and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (relationship === "self") return null;
  return (
    <div className={styles.actions} aria-busy={busy}>
      {choices[relationship].map(action => (
        <button key={action} disabled={busy}
          className={action === "request" || action === "accept" ? styles.primary : styles.action}
          onClick={() => action === "unfriend" || action === "block" ? setConfirm(action) : void submit(action)}>
          {labels[action]}
        </button>
      ))}
      {error && <p className={styles.error} role="alert">{error}</p>}
      {confirm && <Dialog title={labels[confirm]} onDismiss={() => setConfirm(null)}>
        <p className={styles.explain}>{confirm === "block"
          ? `Block @${tag}? This removes any friendship and cancels requests and invitations. Unblocking won’t restore them.`
          : `Remove @${tag} from friends? You’ll stop sharing stats and pending invitations will be cancelled.`}</p>
        <div className={styles.actions}>
          <button className={styles.action} onClick={() => setConfirm(null)}>Cancel</button>
          <button className={styles.primary} onClick={() => void submit(confirm)}>Confirm</button>
        </div>
      </Dialog>}
    </div>
  );
}
