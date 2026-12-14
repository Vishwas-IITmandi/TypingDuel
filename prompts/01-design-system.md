# 01 — MonkeyDuel design system

**Status** done

## Scope

- In scope — frontend tokens, typography, icons, shared layout, accessible controls, multiplayer menu, and static typing and results examples.
- Deferred to plan 02 — home page assembly, keyboard capture, timing, scoring, restart shortcuts, and results behavior.
- Deferred to multiplayer work — matchmaking, room actions, remote updates, and all server work. No changes to the database or API.

## Goal

Solo practice, duels, and rooms should feel like the same place. Keep the words in the same position when typing begins or another player appears. A duel adds a second caret within the same text. The header and test controls stay familiar across modes.

## Design & Decisions

### Live reference

Inspected [Monkeytype](https://monkeytype.com/) in its default Serika Dark theme on 2026-12-14. The screenshots are for visual comparison only. Keep them outside the shipped app.

| Reference | Observation |
| --- | --- |
| [Desktop, 1440 × 900](../frontend/prompt-assets/monkeytype-desktop-1440.png) | A 1280px column, 32px top inset, 36px header, centered control groups and a broad, unboxed three-line word area. Shortcut hints sit above the footer. |
| [Active typing](../frontend/prompt-assets/monkeytype-typing-1440.png) | Navigation and settings fade away. The mark dims. A left-aligned timer occupies the space above the first word. Letters stay in place. |
| [Mobile, 390 × 844](../frontend/prompt-assets/monkeytype-mobile-390.png) | 16px side gutters, symbol-only branding, tighter icon gaps and a single settings trigger. The type stays large and wraps sooner. |
| [Mobile settings](../frontend/prompt-assets/monkeytype-settings-390.png) | A dim backdrop, stacked full-width buttons, separated groups and filled selections. |

### Proposed tokens

Define semantic CSS variables in `frontend/src/app/globals.css` and expose them to Tailwind where useful. Use the measurements below as starting values. Keep colors, font stacks, sizes, spacing, radii and motion in that file.

| Role | Starting value |
| --- | --- |
| Canvas / inset surface | `#323437` / `#2c2e31` |
| Text and correct letters / untyped letters | `#d1d0c5` / `#646669` |
| Selected control / local caret | Separate tokens, both `#e2b714` |
| Incorrect / extra letter | `#ca4754` / `#7e2a33` with an optional underline cue for errors |
| Challenger caret | Proposed cyan `#65d9e7` with a short top flag, unique to MonkeyDuel |
| Fonts | Self-host Roboto Mono for words and controls, Lexend Deca for the original MonkeyDuel wordmark. Use regular weight and stable fallbacks. |
| Type scale | 12px controls and hints, 16px body, 32px words and wordmark, approximately 51px between word baselines |
| Spacing and shape | 4/8/12/16/24/32px spacing, 8px control radius, 36px desktop icon controls, generous touch targets |
| Caret and motion | About 3 × 38px at the default text size, 125ms control transitions, reduced-motion support |

### Components and behavior

- Use a shared header, main region and footer with an original MonkeyDuel symbol and wordmark. Reserve space while controls fade. Keep the word area free of panels, shadows, and decorative borders.
- Build reusable primitives in `frontend/src/components/ui/` for icon buttons, option groups, tooltips, keycaps, menus and dialogs. Include default, hover, focus-visible, selected, pressed and disabled states. Give icon-only controls accessible names and use a brighter muted token for actionable labels if contrast requires it.
- Put a two-player icon button named **Multiplayer** immediately left of **Profile** on both widths. Open an end-aligned dropdown listing **Challenge**, **Join room**, **Host room**, in that order. Keep it within the viewport. Support click, touch, Enter, Space, arrow navigation, Escape, outside click, and predictable focus return. Menu keystrokes must stay out of the future typing engine.
- Show only MonkeyDuel’s modes. Pair time with 15/30/60 seconds and words with 10/25/50 words. Collapse the controls to a settings dialog when space runs out. Preserve the selected option across layouts.
- Provide presentation-only examples for ready, typing, lost focus and results. Use sample values for WPM and accuracy. Give local and challenger carets independent tokens and shapes. When both occupy one position, keep the local bar visible and the challenger flag above it. Neither changes text width or wrapping.
- Verify the components together in a development-only preview. Menu selections can display the chosen action in the preview. Keep the home route untouched until plan 02. Ship no placeholder navigation or simulated matches.

## Invariants Touched

- **1 — Immediate typing.** Rendering a character or moving a caret must never require a network request or wait for a visual transition.
- **6 — Tokens.** Components consume semantic tokens exclusively. Add new visual values to the token file first.
- **2–5 — Match rules.** Preview data stays local. No authoritative state, word generation, network boundaries or match transitions are introduced.

## Steps

- [x] Inspect the live reference, save four screenshots and record the measurements.
- [x] Define tokens, load fonts and create the original brand mark.
- [x] Build the responsive layout and shared controls.
- [x] Implement the multiplayer menu and compact settings dialog with keyboard and touch support.
- [x] Compose the preview with static typing, overlapping caret and result examples.
- [x] Verify, record results and update the plan index.

## Verification

- [x] From `frontend/`, run `npm run lint`, `npm run typecheck`, and `npm run build`. Record real output.
- [x] Compare screenshots at 1440 × 900 and 390 × 844. Check alignment, wrapping, stable word positions, visible overlapping carets and absence of horizontal scrolling.
- [x] Test menu order, keyboard navigation, dismissal, focus return and touch targets. Check dialog focus containment and retained mode selection.
- [x] Check contrast, reduced motion, accessible names and focus indicators. Verify no raw visual values in components.
- [x] Confirm the preview is unavailable in production and no gameplay or backend behavior was added.

## Result

Built the shared primitives in `frontend/src/components/ui/`, the mark in `frontend/src/app/icon.svg` and the tokens in `frontend/src/app/globals.css`. Fontsource serves both fonts locally. Lucide supplies control icons.

Run `npm run dev` from `frontend/` and open `/design-system`. Keys 1–6 show ready, typing, duel, overlap, unfocused and results. Escape returns to ready. The footer also exposes each state and a contrast toggle. The menu reports the selected action locally. Profile is disabled. Words, timer and metrics are static examples.

| Check | Observed result |
| --- | --- |
| `npm run lint` | `eslint .` exited 0 |
| `npm run typecheck` | `tsc --noEmit` exited 0 |
| `npm run build` | `Compiled successfully in 2.2s` and `Generating static pages using 6 workers (5/5)`, exit 0 |
| Route smoke tests | Development preview 200. Production preview 404 with no sample content. Production home 200 with empty main. |
| Browser layout | No horizontal scrolling across all six states at 1440, 390 and 320px. The first letter stayed at (90, 334) on desktop and (26, 216) on mobile. Both carets were inside the visible area and shared coordinates in overlap mode. |
| Controls | Enter, Space, arrows, Escape, outside click and focus return passed. Tab and Shift+Tab wrapped inside the dialog. The 50-word selection survived resizing. Emulated touch selected Challenge and 60 seconds. The mobile menu trigger measured 44 × 44px. |
| Accessibility | Controls had visible focus and accessible names. Reduced motion computed to 0s. Label contrast measured 5.18:1. Reference untyped text measured 2.17:1 and errors 2.70:1. The high-contrast option raises these to 4.65:1 and 5.36:1 and underlines errors. |
| Token scan | No raw colors, dimensions, font families or inline styles found in components. |

## What We Learned

The reference preserves typing size on small screens by collapsing controls. Hiding secondary UI during typing works because the word area stays fixed.

The original challenger position fell outside the three visible mobile lines. The fixture now exercises both carets at narrow widths. Dialog cleanup runs before unmount so the browser can restore focus.

Proposed AGENTS.md addition — Verify shared typing UI at `/design-system` in development, including overlapping carets and high contrast at 390px.
