import Link from "next/link";
import type { ReactNode } from "react";
import styles from "./account.module.css";

export function AccountFrame({ children }: { children: ReactNode }) {
  return (
    <main className={styles.frame}>
      <Link className={styles.brand} href="/" aria-label="TypingDuel home">typingduel</Link>
      {children}
      <Link className={styles.back} href="/">Back to practice</Link>
    </main>
  );
}
