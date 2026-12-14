"use client";

import { useId, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { X } from "lucide-react";
import { IconButton } from "./controls";
import styles from "./controls.module.css";

export function Dialog({ title, onDismiss, children }: {
  title: string;
  onDismiss: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();

  useLayoutEffect(() => {
    const element = ref.current!;
    element.showModal();
    return () => element.close();
  }, []);

  function handleKey(event: KeyboardEvent<HTMLDialogElement>) {
    event.stopPropagation();
    if (event.key !== "Tab") return;
    const controls = event.currentTarget.querySelectorAll<HTMLElement>(
      'button:enabled, input:enabled:not([type="radio"]), input:checked:enabled, a[href], select:enabled, textarea:enabled',
    );
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (event.target === (event.shiftKey ? first : last)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={heading}
      className={styles.dialog}
      onCancel={onDismiss}
      onKeyDown={handleKey}
      onClick={(event) => {
        if (event.target === event.currentTarget) onDismiss();
      }}
    >
      <div className={styles.panel}>
        <header>
          <h2 id={heading}>{title}</h2>
          <IconButton icon={X} label="Close" align="end" onClick={onDismiss} />
        </header>
        {children}
      </div>
    </dialog>
  );
}
