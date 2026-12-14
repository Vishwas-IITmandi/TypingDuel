"use client";

import { memo, useLayoutEffect, useRef, type FormEvent, type Ref } from "react";
import { Letter, Word } from "./typing";

const PracticeWord = memo(function PracticeWord({ target, typed, current, rival }: {
  target: string;
  typed?: string;
  current: boolean;
  rival?: number;
}) {
  const value = typed ?? "";
  const letters = target + value.slice(target.length);
  return (
    <Word>
      {Array.from(letters, (char, j) => (
        <Letter key={j} rival={rival === j} local={current && j === value.length}
          state={j >= target.length ? "extra"
            : j >= value.length ? (!current && typed ? "missed" : "pending")
            : char === value[j] ? "correct" : "incorrect"}
        >{char}</Letter>
      ))}
      {((current && value.length === letters.length) || rival === letters.length) &&
        <Letter local={current && value.length === letters.length} rival={rival === letters.length}>{""}</Letter>}
    </Word>
  );
});

export const Passage = memo(function Passage({ words, typed, rival }: {
  words: string[]; typed: string[]; rival?: { index: number; offset: number };
}) {
  const current = typed.length - 1;
  return words.slice(0, current + 50).map((target, i) => (
    <PracticeWord key={i} target={target} typed={typed[i]} current={i === current}
      rival={i === rival?.index ? Math.min(rival.offset, target.length) : undefined} />
  ));
});

export function useViewport(typed: string[], finished: boolean) {
  const viewport = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = viewport.current;
    if (!box) return;
    function followCaret() {
      const caret = box?.querySelector("[data-caret]");
      if (!box || !caret) return;
      const rect = caret.getBoundingClientRect();
      const center = rect.top + rect.height / 2 - box.getBoundingClientRect().top + box.scrollTop;
      const row = parseFloat(getComputedStyle(box.firstElementChild!).lineHeight);
      box.scrollTop = Math.max(0, Math.round(center / row - 0.5) - 1) * row;
    }
    followCaret();
    const observer = new ResizeObserver(followCaret);
    observer.observe(box.firstElementChild!);
    return () => observer.disconnect();
  }, [typed, finished]);
  return viewport;
}

export function TypingInput({ ref, press, className, label, onFocus, onBlur }: {
  ref: Ref<HTMLInputElement>; press: (key: string) => void; className: string;
  label: string; onFocus?: () => void; onBlur?: () => void;
}) {
  function onInput(event: FormEvent<HTMLInputElement>) {
    const native = event.nativeEvent as InputEvent;
    // Keep a sentinel so mobile keyboards can delete even at a word boundary.
    event.currentTarget.value = " ";
    if (native.inputType === "deleteContentBackward") press("Backspace");
    if (native.inputType === "insertText" && native.data?.length === 1) press(native.data);
  }
  return (
    <input
      ref={ref}
      className={className}
      aria-label={label}
      autoCapitalize="none" autoComplete="off" autoCorrect="off"
      spellCheck={false} defaultValue=" "
      onFocus={onFocus}
      onBlur={onBlur}
      onPaste={event => event.preventDefault()}
      onDrop={event => event.preventDefault()}
      onInput={onInput}
      onKeyDown={event => {
        if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
        if (event.key === "Backspace" || event.key.length === 1) {
          event.preventDefault();
          press(event.key);
        }
      }}
    />
  );
}
