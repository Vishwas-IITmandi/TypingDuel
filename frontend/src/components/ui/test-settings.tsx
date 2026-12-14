"use client";

import { Clock, Settings2, Type } from "lucide-react";
import { Dialog } from "./dialog";
import { OptionGroup } from "./controls";
import styles from "./test-settings.module.css";

const modes = [
  { value: "time", icon: Clock },
  { value: "words", icon: Type },
] as const;

const presets = {
  time: [15, 30, 60],
  words: [10, 25, 50],
};

export type TestOptions = {
  mode: keyof typeof presets;
  time: number;
  words: number;
};

export function TestSettings({ options, onChange, open, onOpenChange, onPick }: {
  options: TestOptions;
  onChange: (next: TestOptions) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick?: () => void;
}) {
  const { mode } = options;
  function groups(layout: "inline" | "stack") {
    return (
      <>
        <OptionGroup
          label="Test mode"
          layout={layout}
          value={mode}
          options={modes}
          onChange={(mode) => onChange({ ...options, mode })}
        />
        <OptionGroup
          label={mode === "time" ? "Seconds" : "Word count"}
          layout={layout}
          value={options[mode]}
          options={presets[mode].map((value) => ({ value }))}
          onChange={(value) => onChange({ ...options, [mode]: value })}
        />
      </>
    );
  }

  return (
    <>
      <div className={styles.bar} onClick={event => {
        if (event.detail && event.target instanceof HTMLInputElement) onPick?.();
      }}>{groups("inline")}</div>
      <button
        className={styles.compact}
        type="button"
        aria-haspopup="dialog"
        onClick={() => onOpenChange(true)}
      >
        <Settings2 aria-hidden />test settings
      </button>
      {open && (
        <Dialog title="test settings" onDismiss={() => onOpenChange(false)}>
          {groups("stack")}
          <button className={styles.done} onClick={() => onOpenChange(false)}>done</button>
        </Dialog>
      )}
    </>
  );
}
