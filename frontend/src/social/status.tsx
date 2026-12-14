import { RefreshCw } from "lucide-react";
import Link from "next/link";
import type { ApiError } from "@/account/player";
import { IconButton } from "@/components/ui/controls";
import styles from "./social.module.css";

export function ReadStatus({ error, load }: { error?: ApiError["error"]; load: () => void }) {
  if (!error) return <p role="status">Loading…</p>;
  if (error === "setup_required") return <Link href="/onboarding">Finish setup to use friends and profiles</Link>;
  if (error === "unauthorized") return <Link href="/sign-in">Sign in again</Link>;
  if (error === "not_found") return <p role="status">Player not found. <Link href="/friends">Search again</Link></p>;
  return <p role="alert">Couldn’t load this page. <button className={styles.action} onClick={load}>Try again</button></p>;
}

export function Refresh({ load }: { load: () => void }) {
  return <IconButton label="Refresh" icon={RefreshCw} onClick={load} />;
}
