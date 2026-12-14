import type { ReactNode, Ref } from "react";
import styles from "./typing.module.css";

export type LetterState = "correct" | "incorrect" | "extra" | "pending" | "missed";

export function Letter({ children, state = "pending", local, rival }: {
  children: string;
  state?: LetterState;
  local?: boolean;
  rival?: boolean;
}) {
  return (
    <span className={styles.letter} data-state={state}>
      {rival && <span aria-hidden className={styles.rival} />}
      {local && <span aria-hidden data-caret className={styles.local} />}
      {children}
    </span>
  );
}

export function Word({ children }: { children: ReactNode }) {
  return <span className={styles.word}>{children}</span>;
}

export function TypingArea({ children, heading, action, overlay, input, viewportRef }: {
  children: ReactNode;
  heading: ReactNode;
  action?: ReactNode;
  overlay?: ReactNode;
  input?: ReactNode;
  viewportRef?: Ref<HTMLDivElement>;
}) {
  return (
    <section aria-label="Typing area" className={styles.area}>
      <div className={styles.heading}>{heading}</div>
      <div ref={viewportRef} className={styles.viewport}>
        <div className={styles.words} data-blurred={!!overlay}>{children}</div>
      </div>
      {input}
      {overlay && <div className={styles.overlay}>{overlay}</div>}
      <div className={styles.action}>{action}</div>
    </section>
  );
}

export function Progress({ children }: { children: ReactNode }) {
  return <span className={styles.progress}>{children}</span>;
}

export function Metrics({ items }: {
  items: readonly { label: string; value: string }[];
}) {
  return (
    <dl className={styles.metrics}>
      {items.map(({ label, value }) => (
        <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
      ))}
    </dl>
  );
}
