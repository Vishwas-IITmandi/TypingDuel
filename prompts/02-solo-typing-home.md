# 02 — Solo typing on the home page

**Status** done

Approved for implementation on 2026-12-14.

## Scope

- Build English solo practice at `/` with timed and fixed-word tests, immediate feedback, restart, and a detailed report for the completed run.
- Leave profile, multiplayer and unrelated navigation visible and disabled. Keep the development preview separate. Defer accounts, history, online matches, backend and database changes.

## Goal

Open the home page and type immediately. After a run, see speed and accuracy at a glance, identify slow sections and mistakes, and start another test without reaching for the mouse.

## Design & Decisions

### Practice

- Compose the shared shell, settings, typing and control primitives in a client component under the Next.js home page. Use the four desktop, active, mobile and settings references in `frontend/prompt-assets/` and the tokens from plan 01. Keep three lines of words visible and the first word stationary when controls fade.
- Default to 30 seconds. Offer 15/30/60 seconds and 10/25/50 words. Use a seeded local pool of common English words for practice. Generate fresh text on restart and allow a retry with the same sequence from results.
- Start on the first printable character. Use a monotonic clock, show remaining seconds or word progress, and keep time running when focus is lost. Finish at the deadline or when the last word is typed correctly or submitted with Space.
- Show correct, incorrect, skipped and extra letters. Support Space, Backspace, touch keyboards, focus recovery and a restart button reachable with Tab then Enter. Keep settings, browser shortcuts and paste out of the score. Keep the caret in view as lines wrap or the viewport changes.

### Results

- Lead with WPM and accuracy beside a responsive chart of speed over time. Distinguish net and raw speed and mark mistakes. Let users inspect samples by pointer, touch or keyboard. Stack headline numbers above the chart on narrow screens.
- Show raw WPM, consistency, elapsed time, test settings and labeled correct, incorrect, extra and missed character counts. Provide short explanations and actions for the next test and retry.
- Use five characters per word. Count correct words and earned spaces for WPM, and all retained typed characters for raw WPM. Track accuracy from correct input attempts divided by all scored attempts, so correcting a mistake preserves its effect on accuracy. Exclude unattempted text after time expires.
- Derive consistency from the variation in raw speed across time intervals. Handle short runs, zero speed and partial intervals explicitly. Calculate all values from the run, with no sample data or persistent keystroke storage.

## Invariants Touched

- **1** — Update the caret and letters locally with each input.
- **2–5** — Solo practice has local, unofficial results. Keep official word lists, timing, scoring, match transitions and seeds under server ownership for multiplayer. Introduce no REST or WebSocket boundaries.
- **6** — Map new chart, layout and feedback values to semantic tokens in `frontend/src/app/globals.css` before styling components.

## Steps

- [x] Define missing visual tokens and the solo engine's input, timing, word generation and scoring rules.
- [x] Implement the engine and deterministic tests for scoring, progress and completion.
- [x] Assemble the home page with responsive settings, input, focus, scrolling and restart behavior.
- [x] Build the results chart, metric explanations and next-test and retry actions.
- [x] Verify the feature, record evidence, complete this plan and update the index.

## Verification

- [x] From `frontend/`, run engine tests, `npm run lint`, `npm run typecheck` and `npm run build`. Record actual output.
- [x] Check known scoring examples, corrected mistakes, extra and skipped letters, idle intervals, timer expiry, final-word completion and restart cleanup.
- [x] Exercise both modes, all presets, focus loss, mobile input, keyboard restart, chart inspection, retry and disabled navigation in a browser.
- [x] Compare 1440 × 900 and 390 × 844 against the supplied references. Check word stability, caret visibility, results readability, keyboard focus and horizontal overflow.

## Result

The home route now opens a solo test with a fresh seed and a 30-second default. The practice engine, keyboard and mobile input, chart and results live in `frontend/src/solo/`. Results are local and last until the next run. Unrelated header controls are disabled.

| Check from frontend | Observed output |
| --- | --- |
| `npm test` | `tests 7`, `pass 7`, `fail 0`, exit 0. Node 24 also issued `MODULE_TYPELESS_PACKAGE_JSON` while loading engine.ts as an ES module. |
| `npm run lint` | `eslint .`, exit 0 |
| `npm run typecheck` | `tsc --noEmit`, exit 0 |
| `npm run build` | `Compiled successfully in 822ms` and `Generating static pages using 6 workers (5/5) in 248ms`, exit 0 |
| Development | A second `npm run dev` exited 1 with `Another next dev server is already running.` Reused the workspace server on port 3000. Both / and /design-system returned 200. |
| Production | `npm start -- --hostname 127.0.0.1 --port 3017` printed `Ready in 356ms`. Home returned 200. A corrected typo yielded 98% accuracy with zero remaining incorrect characters. A timed run finished unfocused at 15s with 70 correct characters, 56 WPM and 100% accuracy. |
| Browser controls | Selected all six presets. Tab then Enter restarted during typing and after results. Retry restored the original words. The chart responded to hover, keyboard and emulated touch. All five header buttons were disabled. |
| Layout | Compared ready, active and mobile settings against the four references. The first caret stayed at y=331.2 on desktop and y=218 on mobile when typing began. Results fit 1440 × 900 and 390 × 844 without scrolling. Checked mobile input in Chromium touch emulation. Physical phone keyboards remain untested. |
| Token scan | No matches for raw hex colors, px/rem/em dimensions, inline styles or font-family declarations in the UI and solo folders. |

## What We Learned

Separate keystroke history from the retained text so correcting a word restores its WPM credit while the original error remains visible on the chart. Short final samples can distort consistency and are folded into the previous interval when shorter than half a second.

Proposed AGENTS.md addition — Run `npm test` in `frontend/` after typing or scoring changes and verify Tab then Enter from both practice and results.
