// The client predicts the same edit immediately. Only the server counts attempts.
export function edit(words: string[], typed: string[], key: string, fixed: boolean) {
  const i = typed.length - 1;
  const value = typed[i];
  const word = words[i];
  const previous = typed.slice(0, i);
  if (key === "Backspace") {
    const next = value ? [...previous, value.slice(0, -1)] : i ? previous : typed;
    return { typed: next, attempt: false, mistake: false, done: false };
  }
  const space = key === " ";
  const mistake = space ? word !== value : key !== word[value.length];
  const advance = space && value && i + 1 < words.length && (!fixed || !mistake);
  const next = advance ? [...typed, ""] : space || value.length >= 32 ? typed : [...previous, value + key];
  const done = fixed && next.length === words.length && next.at(-1) === words.at(-1);
  return { typed: next, attempt: true, mistake, done };
}
