# 06 — Live friend duels and rematches

**Status** done

Approved on 2026-12-15 for implementation in a fresh session.

## Scope

- Add Duel navigation, a scrollable friend picker, direct challenges, live invitation notifications, synchronized 1v1 typing, results and rematches.
- Keep guest and signed-in practice and the existing Friends and Profile screens available. Defer rooms, matchmaking, spectator mode, chat, push notifications outside the app and deployment.

## Goal

Two friends can start a typing race from separate browsers. The challenger sees exactly how long the invitation remains open. The recipient can respond without a dialog interrupting their typing. Both see the same words, an opponent indicator, an official result and a way to play again.

## Design & Decisions

### Challenge and response

1. **Duel** opens a protected `/duel` screen. Reuse the time and word controls above a keyboard-scrollable list of accepted friends, with a **Challenge** button for each. Default to 30 seconds. Support 15, 30 or 60 seconds and 10, 25 or 50 words. An empty list links to Friends.
2. **Challenge** immediately sends the selected preset. After the server confirms, blur and disable the picker. Center only the slowly pulsing text “Waiting for @username to accept” and a steady timer counting down from 60 seconds. Use the server expiry so refresh cannot restart it. Allow Escape or Back to cancel. Honor reduced motion.
3. **Incoming challenge** slides left from the right edge into a small notification directly below the Friends and Profile icons. Show the challenger, preset, remaining seconds and exactly two actions, **Accept** and **Reject**. No modal, backdrop, focus change or capture of typing shortcuts. Announce the invitation once. Keep it accessible on home, friends, profile, duel picker and results, including during solo focus. Only an explicit acceptance leaves a solo run.
4. **Accept** takes both players to the same game. **Reject**, cancellation, expiry, unfriend or block clears the invitation on both sides and returns the challenger to the picker with a brief reason. Enforce a strict server cutoff at 60 seconds. Never start a game from a stale notification.

### Playing and rematching

- Wait for both clients to be ready, then show a shared three-second countdown. Start on the server clock. Reuse the typing surface, local caret and distinct rival caret, with both handles and live progress. Render each keystroke locally. Keep opponent traffic limited to progress and score summaries.
- Follow [plan 03](03-core-schema.md). The server generates a shared, versioned passage from a fresh seed, processes ordered input and computes official metrics. Timed races rank by net WPM. Word races require every word correct, rank by elapsed time and have the existing 180-second ceiling. Corrected errors still count. Resolve ties by accuracy at full precision, then draw. Keep solo rules unchanged.
- In word races, show a finished player's time while the opponent finishes or the deadline arrives. Handle unfinished players according to the existing result rules. After both performances resolve, show victory, defeat, draw or no finish, both players' WPM and accuracy when available, elapsed time and any forfeit. Refresh profile and head-to-head statistics from persisted results.
- Either player can choose **Rematch** or return to the picker. Rematch sends the same opponent a new 60-second invitation with the previous preset. Require consent again. A successful rematch creates a new game and seed. Simultaneous clicks must never create two rounds.
- A departure before active play carries no penalty. Explicitly quitting an active duel forfeits. Allow a disconnected player 10 seconds to resume, capped by the official deadline. Keep the timer running and preserve completed scores. A pre-start cancellation must leave no scored result.

### Server and client

- Reuse the Clerk identity and Friends API from [plan 05](05-friends-and-profiles.md). Keep an authenticated WebSocket connection in a client provider under the root Clerk provider so navigation preserves invitations. Verify origin and session before subscribing, recheck session validity and clear state on sign-out or account change. Keep credentials out of URLs and logs. Restrict game data and controls to participants. Use one controlling tab per player.
- Attach a WebSocket server to the Express HTTP server. Neither lockfile currently declares `ws`. Check compatible dependencies and docs before adding the transport. Start with a single backend process for live state and timers. Persist invites, game phases and results through the existing Prisma singleton. On reconnect, restore authoritative state and pending invitations with their original deadlines. Recover interrupted games after a process restart without fabricating scores.
- Extend `backend/src/invites.ts` for rejection, cancellation and expiration. Reuse its transactional friend, block, recipient and deadline checks. Allow one outgoing challenge at a time, prevent duplicate and reciprocal invitations, and present incoming invitations one at a time without extending their lifetimes. Refuse a second active match and clear competing invitations on acceptance. Deliver pending challenges on reconnect if still valid.
- Reuse `games.ts` for countdown, start and atomic finalization. Validate and sequence gameplay input, reject invalid or replayed events, synchronize clocks and reconcile local progress on reconnect. Never trust client-submitted totals or retain raw input in storage. No schema change is anticipated.
- Use the four screenshots in `frontend/prompt-assets/` for header anchors, mobile spacing, focused typing and controls. There is no dedicated duel mockup. Define any new visual and motion tokens in `globals.css` before building the screens.

## Invariants Touched

- **1** Local keystrokes render immediately. The invitation never takes focus.
- **2, 3** The server owns the seed, words, countdown, timer, final WPM, accuracy and winner.
- **4** Strict Zod schemas validate REST and WebSocket messages in both directions.
- **5** Enforce waiting → countdown → active → finished once per played game. A pending invitation is separate from a game.
- **6** Reuse design tokens, keyboard controls, responsive shell and reduced-motion behavior.

## Steps

- [x] Define typed messages, authenticate sockets and implement reconnect and session cleanup.
- [x] Extend invitation transactions, expiry and notifications, including concurrent challenges and friend changes.
- [x] Implement the deterministic duel engine, synchronized phases, live progress, reconnection, scoring and atomic results.
- [x] Add tokens, Duel entry, friend picker, waiting state and incoming notification.
- [x] Connect the playable duel, results and rematch flow. Refresh profile data.
- [x] Run verification, record evidence and update this plan and the index.

## Verification

- [x] Run `npm run lint`, `npm run typecheck` and `npm run build` in both apps, backend `npm run test:db`, frontend `npm test`, `npm run test:auth`, `npm run test:social` and dedicated duel tests. Record actual output.
- [x] Use two independent player sessions and an unrelated viewer. Test friend eligibility, missing or expired sessions, invalid messages, duplicate tabs, crossed challenges, accept versus reject or cancellation, blocking and expiry just before, at and after 60 seconds.
- [x] Exercise all presets, identical passages, early input, late input, timer drift, replayed keys, corrections, ties, timeouts, disconnects, forfeits and one-time result writes. Verify rematches preserve settings, change the seed and update both profiles exactly once.
- [x] Compare 1440px and 390px against the references. Check scrolling, long handles, keyboard-only operation, mobile input, waiting text and timer, reduced motion, notification direction and position, and uninterrupted solo focus when an invite arrives.

## Result

Implemented on 2026-12-15. Open `/duel` as an onboarded player and choose a
friend. Challenges and rematches use the existing friendship graph and expire
60 seconds after creation. Reloading restores the original deadline. The
recipient can finish solo practice uninterrupted, reject the challenge or
accept it. A second tab waits for the controlling tab to close.

The Express HTTP server handles `/duel` upgrades with `ws` 8.23.2. It checks
the origin, verifies Clerk session tokens sent in the first frame and on
renewal, and binds the socket to the onboarded player. The browser and
server share the strict schemas, deterministic English word generator and
edit rules. Only the owner receives their current typed text on resync.
The rival receives caret position and completion time. The client stores
only the game ID for session-scoped recovery.

The server waits up to 15 seconds for both pages to signal readiness. A
three-second countdown precedes the official start. A live disconnect has
up to 10 seconds of grace. Both result rows commit with the finished game.
The profile and head-to-head views read the same persisted records.

Run one backend process per database. After a restart, the first authenticated
connection triggers cleanup of unscored interrupted duel-v1 games and cancels
their accepted invitations. Pending challenges retain their deadlines.
Finished results remain available. Reconstructing partial scores would
require input data we deliberately do not persist. No schema change was needed.

### Verification on 2026-12-15

Node 24.11.1, npm 11.6.2, Prisma ORM 7.10.1, Next.js 16.5.1. Final command
output is excerpted below. Run both local servers, build the backend first
and use the development test email from [plan 04](04-clerk-onboarding.md).
Set `DUEL_SCREENSHOTS=1` to save the browser captures in ignored frontend/coverage.

| Directory | Command | Observed output |
| --- | --- | --- |
| backend | `npm run lint` | `eslint .`, exit 0 |
| backend | `npm run typecheck` | `tsc --noEmit`, exit 0 |
| backend | `npm run build` | `tsc`, exit 0 |
| backend | `npm run test:db` | `tests 23`, `pass 23`, `fail 0`, `skipped 0`, `duration_ms 18523.4386` |
| backend | `npm run test:duel` | `tests 4`, `pass 4`, `fail 0`, `skipped 0` |
| frontend | `npm run lint` | `eslint .`, exit 0 |
| frontend | `npm run typecheck` | `tsc --noEmit`, exit 0 |
| frontend | `npm run build` | `Compiled successfully in 823ms`, `Generating static pages using 13 workers (12/12)`, `◐ /duel` |
| frontend | `npm test` | `tests 7`, `pass 7`, `fail 0`, `skipped 0` |
| frontend | `npm run test:auth` | `Clerk, practice and player onboarding`, `pass 1`, `fail 0` |
| frontend | `npm run test:social` | `Friends, profiles and completed practice`, `pass 1`, `fail 0` |
| frontend | `npm run test:duel` | `desktop and mobile challenge, solo focus, race and consented rematch`, `pass 1`, `fail 0`, `duration_ms 30694.2768` |

The backend tests cover independent sockets and an unrelated viewer, wrong
origins, missing or expired sessions, duplicate tabs, invalid frames, invitation
races and 59,999/60,000/60,001 ms cutoffs. They check all six presets, delayed
timer callbacks, replayed and late keys, correction, scoring, disconnect grace,
forfeits, results after restart and simultaneous rematch requests.

Chrome verified a real Clerk socket separately. Two browser contexts used
the same development login for protected pages and distinct temporary player
identities on a local WebSocket server. The friend lists were fixtures. The
server processed the actual gameplay and wrote both rounds to local PostgreSQL.
The test checked two plays per player, one win each and different seeds.
Reviewed the 1440×900 and 390×844 captures against all four references, including
the settings dialog, focused typing, two carets, waiting state, notification
placement, long handles and results. Tested keyboard scrolling, Enter, Escape,
reduced motion, mobile input events and reload during a challenge. Separate
live Clerk accounts, physical phone keyboards and production network conditions
were not exercised.

## What We Learned

An initial draw fixture gave just one player a correct key. Accuracy broke
the tie as designed. Both players now type the same input. Browser tests wait
for the visible practice input because Next.js can keep a previous page hidden.
The tests use ES2022-compatible array methods.

Running the database and browser suites concurrently on local Prisma Postgres
caused `08P01` during a constraint test and temporary inbox refresh errors.
Both passed when run sequentially. The pg concurrent-query deprecation and
Node's module-type warning for the solo engine remain non-fatal.

Proposed AGENTS.md addition — Build the backend before frontend `npm run test:duel` and run database-backed suites sequentially on local Prisma Postgres.
