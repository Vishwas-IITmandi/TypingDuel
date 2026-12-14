"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import type { LucideIcon } from "lucide-react";
import { IconButton } from "./controls";
import styles from "./controls.module.css";

export function Menu<T extends string>({ label, icon, caption, items, onSelect }: {
  label: string;
  caption?: string;
  icon: LucideIcon;
  items: readonly { label: T; icon: LucideIcon }[];
  onSelect: (item: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const initialFocus = useRef(0);
  const id = useId();

  useLayoutEffect(() => {
    if (open) focusItem(initialFocus.current);
  }, [open]);

  function focusItem(index: number) {
    const buttons = list.current?.querySelectorAll("button");
    if (buttons?.length) buttons[(index + buttons.length) % buttons.length].focus();
  }

  function dismiss() {
    setOpen(false);
    trigger.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  function handleKey(event: KeyboardEvent<HTMLDivElement>) {
    event.stopPropagation();
    const { key } = event;
    if (key === "Escape" && open) {
      event.preventDefault();
      dismiss();
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(key)) return;
    event.preventDefault();
    const index = Array.from(list.current?.querySelectorAll("button") ?? []).indexOf(event.target as HTMLButtonElement);
    const target = {
      Home: 0,
      End: items.length - 1,
      ArrowDown: index + 1,
      ArrowUp: index < 0 ? items.length - 1 : index - 1,
    }[key]!;
    if (open) focusItem(target);
    else show(target);
  }

  function show(index: number) {
    initialFocus.current = index;
    setOpen(true);
  }

  return (
    <div
      className={styles.anchor}
      ref={root}
      onKeyDown={handleKey}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <IconButton
        ref={trigger}
        icon={icon}
        label={label}
        align="end"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => open ? dismiss() : show(0)}
      />
      {open && (
        <div ref={list} id={id} className={styles.menu} role="menu" aria-label={label}>
          {caption && <div role="presentation" className={styles.caption}>{caption}</div>}
          {items.map(({ label: action, icon: Icon }) => (
            <button
              type="button"
              key={action}
              role="menuitem"
              tabIndex={-1}
              onClick={() => { dismiss(); onSelect(action); }}
            >
              <Icon aria-hidden />{action}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
