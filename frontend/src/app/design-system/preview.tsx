"use client";

import { useEffect, useState } from "react";
import {
  ChartNoAxesColumn, Contrast, DoorOpen, Globe, Keyboard, MousePointer2,
  Plus, RotateCw, Settings, UserRound, UsersRound, Zap,
} from "lucide-react";
import { IconButton, Keycap, OptionGroup } from "@/components/ui/controls";
import { Menu } from "@/components/ui/menu";
import { Shell } from "@/components/ui/shell";
import { TestSettings, type TestOptions } from "@/components/ui/test-settings";
import { Letter, Metrics, Progress, TypingArea, Word } from "@/components/ui/typing";
import styles from "./preview.module.css";

const states = ["ready", "typing", "duel", "overlap", "unfocused", "results"] as const;
type PreviewState = (typeof states)[number];

const actions = [
  { label: "Challenge", icon: Zap },
  { label: "Join room", icon: DoorOpen },
  { label: "Host room", icon: Plus },
] as const;

const sample = (
  "once upon a time the world felt slow and every little thing had " +
  "a sound of its own from the rain on the roof to the wind in the " +
  "trees some days we would walk down to the river and watch the " +
  "water move around the stones"
).split(" ");

function SampleWords({ state }: { state: PreviewState }) {
  const local = state === "ready" || state === "unfocused" ? 0 : 4;
  const rival = state === "duel" ? 6 : state === "overlap" ? local : null;
  return sample.map((word, index) => (
    <Word key={index}>
      {Array.from(word, (char, i) => (
        <Letter
          key={i}
          local={index === local && i === 0}
          rival={index === rival && i === 0}
          state={index >= local ? "pending" : index === 3 && i === 1 ? "incorrect" : "correct"}
        >
          {char}
        </Letter>
      ))}
    </Word>
  ));
}

export function Preview() {
  const [state, setState] = useState<PreviewState>("ready");
  const [options, setOptions] = useState<TestOptions>({ mode: "time", time: 30, words: 25 });
  const [settings, setSettings] = useState(false);
  const [contrast, setContrast] = useState(false);
  const [selection, setSelection] = useState("");
  const focused = state === "typing" || state === "duel" || state === "overlap";

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
      const next = states[Number(event.key) - 1];
      if (next || event.key === "Escape") {
        setState(next ?? "ready");
        setSelection("");
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

  function changeState(next: PreviewState) {
    setState(next);
    setSelection("");
  }

  return (
    <Shell
      focused={focused}
      highContrast={contrast}
      navigation={
        <>
          <IconButton icon={Keyboard} label="Ready" onClick={() => changeState("ready")} />
          <IconButton icon={ChartNoAxesColumn} label="Results" onClick={() => changeState("results")} />
          <IconButton icon={Settings} label="Settings" onClick={() => setSettings(true)} />
        </>
      }
      account={
        <>
          <Menu label="Multiplayer" icon={UsersRound} items={actions} onSelect={setSelection} />
          <IconButton icon={UserRound} label="Profile" disabled />
        </>
      }
      controls={
        <TestSettings options={options} onChange={setOptions} open={settings} onOpenChange={setSettings} />
      }
      footer={
        <div className={styles.footer}>
          <div className={styles.shortcuts}>
            <span><Keycap>1–6</Keycap> switch preview</span>
            <span><Keycap>esc</Keycap> ready</span>
          </div>
          <div className={styles.toolbar}>
            <OptionGroup
              label="Preview state"
              options={states.map((value) => ({ value }))}
              value={state}
              onChange={changeState}
              layout="quiet"
            />
            <button
              type="button"
              aria-label="High contrast"
              aria-pressed={contrast}
              className={styles.contrast}
              onClick={() => setContrast(!contrast)}
            >
              <Contrast aria-hidden />{contrast ? "high contrast" : "serika dark"}
            </button>
          </div>
        </div>
      }
    >
      <div className={styles.notice} role="status">{selection && `Preview · ${selection}`}</div>
      {state === "results" ? (
        <Metrics items={[{ label: "wpm", value: "92" }, { label: "accuracy", value: "98%" }]} />
      ) : (
        <TypingArea
          heading={focused
            ? <Progress>{options.mode === "time" ? options.time - 4 : `4/${options.words}`}</Progress>
            : <><Globe className={styles.icon} aria-hidden />english</>}
          overlay={state === "unfocused" && (
            <button className={styles.restore} onClick={() => changeState("ready")}>
              <MousePointer2 className={styles.icon} aria-hidden />return to ready
            </button>
          )}
          action={!focused && (
            <IconButton icon={RotateCw} label="Preview typing" onClick={() => changeState("typing")} />
          )}
        >
          <SampleWords state={state} />
        </TypingArea>
      )}
    </Shell>
  );
}
