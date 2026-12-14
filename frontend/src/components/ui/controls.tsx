"use client";

import { useId, type ComponentProps, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import styles from "./controls.module.css";

type IconProps = Omit<ComponentProps<"button">, "children"> & {
  icon: LucideIcon;
  label: string;
  align?: "center" | "end";
};

export function IconButton({ icon: Icon, label, align, ...props }: IconProps) {
  return (
    <button type="button" className={styles.iconButton} aria-label={label} {...props}>
      <Icon aria-hidden />
      <span aria-hidden className={styles.tip} data-align={align}>{label}</span>
    </button>
  );
}

export function Keycap({ children }: { children: ReactNode }) {
  return <kbd className={styles.key}>{children}</kbd>;
}

type Choice<T> = { value: T; label?: string; icon?: LucideIcon };

export function OptionGroup<T extends string | number>({
  label, options, value, onChange, layout = "inline",
}: {
  label: string;
  options: readonly Choice<T>[];
  value: T;
  onChange: (value: T) => void;
  layout?: "inline" | "stack" | "quiet";
}) {
  const name = useId();
  return (
    <fieldset aria-label={label} className={styles.group} data-layout={layout}>
      {options.map(({ value: option, label: text, icon: Icon }) => (
        <label key={option}>
          <input
            type="radio"
            name={name}
            value={option}
            checked={value === option}
            onChange={() => onChange(option)}
          />
          {Icon && <Icon aria-hidden />}
          {text ?? option}
        </label>
      ))}
    </fieldset>
  );
}
