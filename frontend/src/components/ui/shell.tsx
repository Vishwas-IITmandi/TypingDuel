import type { ReactNode } from "react";
import styles from "./shell.module.css";

function Brand() {
  return (
    <div className={styles.brand} aria-label="MonkeyDuel" role="img">
      <span>monkeyduel</span>
    </div>
  );
}

export function Shell({ navigation, account, controls, children, footer, focused, highContrast, results, page }: {
  page?: boolean;
  navigation: ReactNode;
  account: ReactNode;
  controls: ReactNode;
  children: ReactNode;
  footer: ReactNode;
  focused: boolean;
  highContrast: boolean;
  results?: boolean;
}) {
  return (
    <div
      className={styles.shell}
      data-focused={focused}
      data-contrast={highContrast ? "high" : "normal"}
    >
      <header className={styles.header}>
        <Brand />
        <div className={styles.navigation} inert={focused}>{navigation}</div>
        <div className={styles.account} inert={focused}>{account}</div>
      </header>
      <div className={styles.controls} inert={focused}>{controls}</div>
      <main className={styles.content} data-results={results} data-page={page}>{children}</main>
      <footer>{footer}</footer>
    </div>
  );
}
