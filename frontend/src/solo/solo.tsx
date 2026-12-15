"use client";

import {
  useCallback, useEffect, useLayoutEffect, useRef, useState,
} from "react";
import {
  ChartNoAxesColumn, Globe, Keyboard, MousePointer2, RotateCw, DoorOpen,
  UsersRound, Swords,
} from "lucide-react";
import { IconButton, Keycap } from "@/components/ui/controls";
import { Shell } from "@/components/ui/shell";
import { Account } from "@/account/account";
import { useSession } from "@clerk/nextjs";
import { useRouter } from "next/navigation";
import { SaveResult, type Attempt } from "./save-result";
import { TestSettings, type TestOptions } from "@/components/ui/test-settings";
import { Progress, TypingArea } from "@/components/ui/typing";
import { Passage, TypingInput, useViewport } from "@/components/ui/passage";
import { createRun, update } from "./engine";
import { Report } from "./report";
import styles from "./solo.module.css";

const defaults: TestOptions = { mode: "time", time: 30, words: 25 };

function freshSeed() {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

export function Solo({ seed }: { seed: number }) {
  const { session } = useSession();
  const router = useRouter();
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [isRetry, setIsRetry] = useState(false);
  const [run, setRun] = useState(() => createRun(defaults, seed));
  const [settings, setSettings] = useState(false);
  const [blurred, setBlurred] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const restoreOnMount = useRef(false);
  const { options, finished, start, typed } = run;
  const viewport = useViewport(typed, finished);
  const active = start !== null && !finished;
  const focused = active && !blurred && !settings;

  function focusTyping() {
    input.current?.focus({ preventScroll: true });
    setBlurred(false);
  }

  function restart(next = options, retrySeed?: number) {
    restoreOnMount.current = finished;
    setAttempt(null);
    setIsRetry(retrySeed !== undefined);
    setRun(createRun(next, retrySeed ?? freshSeed()));
    setBlurred(false);
    if (!settings) focusTyping();
  }

  useLayoutEffect(() => {
    if (!settings && !finished && (restoreOnMount.current || matchMedia("(pointer: fine)").matches)) {
      input.current?.focus({ preventScroll: true });
      restoreOnMount.current = false;
    }
  }, [settings, finished]);

  useEffect(() => {
    if (!active || options.mode !== "time") return;
    function tick() {
      const now = performance.now();
      setRun(current => update(current, now));
    }
    const timer = window.setInterval(tick, 200);
    window.addEventListener("focus", tick);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", tick);
    };
  }, [active, options.mode]);

  const press = useCallback((key: string) => {
    const now = performance.now();
    if (run.start === null && session && /^[!-~]$/.test(key)) {
      setAttempt({ id: crypto.randomUUID(), sessionId: session.id, isRetry });
    }
    setRun(current => update(current, now, key));
  }, [run.start, session, isRetry]);

  useEffect(() => {
    if (settings || finished) return;
    const loseFocus = () => setBlurred(true);
    const gainFocus = () => {
      if (document.activeElement === input.current) setBlurred(false);
    };
    function resume(event: KeyboardEvent) {
      if (event.target !== document.body || event.metaKey || event.ctrlKey ||
          event.altKey || event.isComposing || event.defaultPrevented) return;
      if (event.key.length === 1 || event.key === "Backspace") {
        event.preventDefault();
        focusTyping();
        press(event.key);
      }
    }
    window.addEventListener("keydown", resume);
    window.addEventListener("blur", loseFocus);
    window.addEventListener("focus", gainFocus);
    return () => {
      window.removeEventListener("keydown", resume);
      window.removeEventListener("blur", loseFocus);
      window.removeEventListener("focus", gainFocus);
    };
  }, [settings, finished, press]);

  const progress = options.mode === "time"
    ? Math.ceil(options.time - run.elapsed / 1000)
    : `${typed.length - 1}/${options.words}`;

  return (
    <Shell
      results={finished}
      focused={focused}
      highContrast={false}
      navigation={<>
        <IconButton icon={Keyboard} label="Solo typing" aria-pressed disabled />
        <IconButton icon={Swords} label="Duel" onClick={() => router.push("/duel")} />
        <IconButton icon={ChartNoAxesColumn} label="Statistics" onClick={() => router.push("/profile")} />
        <IconButton icon={DoorOpen} label="Rooms" onClick={() => router.push("/rooms")} />
      </>}
      account={<>
        <IconButton icon={UsersRound} label="Friends" onClick={() => router.push("/friends")} />
        <Account />
      </>}
      controls={
        <TestSettings options={options}
          onChange={next => {
            setAttempt(null);
            setIsRetry(false);
            setRun(createRun(next, freshSeed()));
          }}
          onPick={focusTyping}
          open={settings} onOpenChange={open => {
            restoreOnMount.current = !open && !finished;
            setSettings(open);
          }} />
      }
      footer={
        <div className={styles.hints} data-hidden={focused}>
          <span><Keycap>tab</Keycap> + <Keycap>enter</Keycap> restart test</span>
          {!finished && <span><Keycap>space</Keycap> next word</span>}
        </div>
      }
    >
      {finished ? (
        <Report run={run} next={() => restart()} retry={() => restart(options, run.seed)}>
          {session && attempt?.sessionId === session.id && (
            <SaveResult run={run} attempt={attempt} session={session} />
          )}
        </Report>
      ) : (
        <div className={styles.practice} data-ready={!active} data-focused={focused}>
          <TypingArea
            viewportRef={viewport}
            heading={active ? <Progress>{progress}</Progress> : <>
              <Globe className={styles.icon} aria-hidden />english
            </>}
            input={
              <TypingInput ref={input} className={styles.input} label="Typing test" press={press}
                onFocus={() => setBlurred(false)} onBlur={() => setBlurred(true)} />
            }
            overlay={blurred && active && (
              <button type="button" className={styles.restore} onClick={focusTyping} tabIndex={-1}>
                <MousePointer2 className={styles.icon} aria-hidden />click or tap to focus
              </button>
            )}
            action={
              <div className={styles.restart}>
                <IconButton icon={RotateCw} label="Restart test" onClick={() => restart()} />
              </div>
            }
          >
            <Passage words={run.words} typed={typed} />
          </TypingArea>
        </div>
      )}
    </Shell>
  );
}
