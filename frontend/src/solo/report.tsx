import { useEffect, useRef, useState, type PointerEvent } from "react";
import { ArrowRight, CircleHelp, RotateCcw } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Metrics } from "@/components/ui/typing";
import { results, type Run } from "./engine";
import styles from "./report.module.css";

function seconds(value: number) {
  return `${Number(value.toFixed(2))}s`;
}

function Chart({ samples }: Pick<Run, "samples">) {
  const [index, setIndex] = useState(samples.length - 1);
  const [inspecting, setInspecting] = useState(false);
  const point = samples[index];
  const duration = samples.at(-1)!.seconds;
  const peak = samples.reduce((max, s) => Math.max(max, s.raw), 0);
  const ceiling = Math.max(20, Math.ceil(peak / 20) * 20);
  const x = (time: number) => 100 * time / duration;
  const y = (rate: number) => 100 - 100 * rate / ceiling;
  const points = (field: "wpm" | "raw") => samples
    .map(s => `${x(s.seconds)},${y(s[field])}`).join(" ");
  const speed = points("wpm");
  const description = `${seconds(point.seconds)}, ${Math.round(point.wpm)} wpm, ${Math.round(point.raw)} raw, ${point.errors} errors`;

  function inspect(event: PointerEvent<HTMLInputElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const time = duration * (event.clientX - box.left) / box.width;
    const last = samples.length - 1;
    const finalMidpoint = (duration + (samples[last - 1]?.seconds ?? 0)) / 2;
    setIndex(time >= finalMidpoint ? last : Math.max(0, Math.round(time) - 1));
    setInspecting(true);
  }

  return (
    <figure className={styles.chart}>
      <figcaption>
        <span>{inspecting ? seconds(point.seconds) : "speed over time"}</span>
        <span className={styles.speed}>wpm {inspecting && Math.round(point.wpm)}</span>
        <span>raw {inspecting && Math.round(point.raw)}</span>
        <span className={styles.errors}>× errors {inspecting && point.errors}</span>
      </figcaption>
      <div className={styles.graph}>
        <div className={styles.scale} aria-hidden>
          {[4, 3, 2, 1, 0].map(n => <span key={n}>{n * ceiling / 4}</span>)}
        </div>
        <div className={styles.plot}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
            <defs>
              <linearGradient id="speed-fill" x2="0" y2="1">
                <stop className={styles.tint} />
                <stop offset="100%" className={styles.clear} />
              </linearGradient>
            </defs>
            {[0, 25, 50, 75, 100].map(n =>
              <line key={n} x2="100" y1={n} y2={n} className={styles.grid} />
            )}
            <polygon fill="url(#speed-fill)" points={`0,100 ${speed} 100,100`} />
            <polyline className={styles.rawLine} points={`0,100 ${points("raw")}`} />
            <polyline className={styles.speedLine} points={`0,100 ${speed}`} />
          </svg>
          <svg aria-hidden>
            {samples.map(s => s.errors > 0 && (
              <text key={s.seconds} className={styles.cross} x={`${x(s.seconds)}%`} y="100%">×</text>
            ))}
            {inspecting && (
              <g className={styles.marker}>
                <line x1={`${x(point.seconds)}%`} x2={`${x(point.seconds)}%`} y2="100%" />
                <circle cx={`${x(point.seconds)}%`} cy={`${y(point.wpm)}%`} />
              </g>
            )}
          </svg>
          <input type="range" min={0} max={samples.length - 1} value={index}
            aria-label="Inspect speed by second" aria-valuetext={description}
            onFocus={() => setInspecting(true)}
            onBlur={() => setInspecting(false)}
            onPointerLeave={e => {
              if (e.currentTarget !== document.activeElement) setInspecting(false);
            }}
            onPointerMove={inspect}
            onPointerDown={e => {
              e.preventDefault();
              e.currentTarget.focus({ preventScroll: true });
              e.currentTarget.setPointerCapture(e.pointerId);
              inspect(e);
            }}
            onChange={e => {
              setInspecting(true);
              setIndex(e.currentTarget.valueAsNumber);
            }}
          />
        </div>
        <div className={styles.time} aria-hidden>
          {[0, 1, 2, 3, 4].map(n => <span key={n}>{seconds(duration * n / 4)}</span>)}
        </div>
      </div>
    </figure>
  );
}

export function Report({ run, next, retry, children }: {
  children?: React.ReactNode;
  run: Run;
  next: () => void;
  retry: () => void;
}) {
  const [help, setHelp] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const { wpm, raw, accuracy, consistency, chars, seconds: elapsed } = results(run);
  const { options } = run;
  const details = [
    ["test type", options.mode === "time" ? `time ${options.time}` : `words ${options.words}`],
    ["raw", Math.round(raw)],
    ["consistency", `${Math.round(consistency)}%`],
    ["time", seconds(elapsed)],
  ];
  useEffect(() => { heading.current?.focus(); }, []);

  return (
    <section className={styles.report} aria-label="Test results">
      <h1 ref={heading} tabIndex={-1} className="sr-only">
        Test complete. {Math.round(wpm)} words per minute, {Math.round(accuracy)} percent accuracy
      </h1>
      <div className={styles.actions}>
        <button onClick={next}><ArrowRight aria-hidden />next test</button>
        <button onClick={retry}><RotateCcw aria-hidden />retry words</button>
        <button onClick={() => setHelp(true)} aria-label="How scoring works">
          <CircleHelp aria-hidden />
        </button>
      </div>
      <div className={styles.summary}>
        <Metrics items={[
          { label: "wpm", value: String(Math.round(wpm)) },
          { label: "accuracy", value: `${Math.round(accuracy)}%` },
        ]} />
        <Chart samples={run.samples} />
      </div>
      <div className={styles.details}>
        <dl>
          {details.map(([label, value]) => (
            <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
          ))}
        </dl>
        <dl>
          {Object.entries(chars).map(([label, value]) => (
            <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
          ))}
        </dl>
      </div>
      {children}
      {help && (
        <Dialog title="how scoring works" onDismiss={() => setHelp(false)}>
          <div className={styles.help}>
            <p><strong>WPM</strong> counts letters in fully correct words and their following spaces. Five characters equal one word.</p>
            <p><strong>Raw</strong> counts everything left in your input, including mistakes. Both lines show average speed up to each point.</p>
            <p><strong>Accuracy</strong> counts correct attempts, including spaces. Deleting a typo keeps the original mistake in this score. A cross marks a second with errors.</p>
            <p><strong>Consistency</strong> measures how steady your keystrokes were each second. Pauses and bursts lower it.</p>
            <p><strong>Character counts</strong> reflect the final text. Correct includes spaces. Extra letters extend a word. Missed letters were skipped.</p>
          </div>
        </Dialog>
      )}
    </section>
  );
}
