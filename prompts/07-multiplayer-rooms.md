# 07 — Private multiplayer rooms

**Status** done

Approved on 2026-12-15 for implementation in a fresh session.

## Scope

- Add a protected Rooms screen, private lobbies, friend invites, join links and codes, live races for two to six players, standings and repeat rounds.
- Keep guest and signed-in practice, Friends, Profiles and Duels working. Defer public matchmaking, spectators, chat, custom passages, tournaments and deployment.

## Goal

One player creates a room, invites friends or shares a link, and starts a race once everyone is ready. Players see the same passage, follow each other's progress and compare official results. The group can race again with a different preset without sharing another code. If the host leaves, the others can keep playing.

## Design & Decisions

### Existing commitments

Follow [plan 03](03-core-schema.md) for seats, host succession, grace periods, ranking and history. Reuse the authenticated connection, input handling and server clock from [plan 06](06-friend-duels.md).

### Getting into a room

- **Rooms** opens `/rooms`. Signed-in, onboarded players can create a room or paste a code or link. A host can open a lobby alone. The host counts toward the six seats.
- **Copy code** and **Copy link** share the existing case-sensitive code. Use a link such as `/rooms#join=…` to keep codes out of request logs. Preserve the entry through sign-in and onboarding, show a Join action and clear the pending code after joining or cancelling. Opening a link alone never claims a seat.
- Connected members can invite accepted friends. Use the existing non-interrupting notification with inviter, room invitation, remaining time, Accept and Reject. Queue room and duel invitations one at a time. Allow cancellation and expire room invites after five minutes. A block, unfriend, sender departure or room closure invalidates the relevant direct invites.
- Links and codes also admit non-friends. Reject a join if either side has blocked the other among current members. Give a neutral unavailable message without revealing block status. Do not expose a private roster to someone who has not joined.
- All entry paths use the same transactional seat allocation. Invitations reserve no seats. Explain full, closed and in-progress states. A full room or running round allows retry while an invitation is still valid. Only reconnecting participants can re-enter a running round.
- Allow one room or duel at a time per player. Serialize simultaneous join, create and duel acceptance attempts. Do not silently move a player, abandon a race or interrupt solo typing. Keep one controlling browser tab per player.

### Lobby and start

- Show a compact roster with avatar or initial, @username, a subtle host indicator, readiness or reconnect status, and occupied seats out of six. Reserved seats count. Place the roster beside the passage on desktop and above it on mobile, keeping the typing area usable with the keyboard open.
- Only the current host changes the preset between rounds. Default to 30 seconds. Reuse the 15/30/60-second and 10/25/50-word controls. Keep the last preset for the next round.
- Each non-host toggles **Ready**. The host's **Start** confirms their readiness. Enable it with at least two players, every member connected and all non-hosts ready. Explain what is missing. Clear readiness on a preset change, host transfer or new round. A returning lobby member must ready up again.
- Recheck the host, preset, membership and readiness under the room lock before starting. Freeze admission during the three-second countdown. A departure or disconnect before active play cancels that start, clears readiness and returns the room to the lobby with no scored result.

### Race and results

- Every round gets a new game ID, round number and seed. Keep the room code for the room's lifetime. Freeze the round participants at the official start. Keep that list separate from current membership.
- Render local typing and the local caret immediately. Show each rival's live progress and finish status in the roster. Keep the passage clear of five overlapping rival carets. Send progress summaries to peers and return a player's own input state only to that player on reconnect.
- Rank timed rounds by net WPM. Word races require every word correct, count corrected errors and rank by elapsed time, with a 180-second ceiling. Break ties by full-precision accuracy, then share placement. Unfinished players receive DNF with no placement. Preserve a completed score when someone leaves.
- Resolve when all competitors have finished or withdrawn, or when time runs out. Continue for remaining racers even if only one is left. Show placement, handle, WPM, accuracy, time and DNF where applicable. An all-DNF round has no winner. Only round participants can see the detailed standings.
- Show **Back to lobby** and **Leave room** after results. Players who stay keep their seats. The host can set up another round. New arrivals between rounds see the lobby. Refresh each player's Room stats and personal bests from committed results.

### Recovery and ownership

- Explicit leave releases the seat immediately. An unfinished active player receives DNF. A connection drop reserves the seat and any host role for ten seconds, capped at the active deadline. The official clock keeps running. Restore the same seat, passage, sequence and progress on an in-time reconnect.
- Reuse the existing host transfer order. Prefer connected friends of the departing host, then other connected members, ordered by join time and seat. A former host cannot reclaim the role automatically. If everyone is disconnected, wait for a member to reconnect or the last reservation to expire.
- Close empty rooms, invalidate links and pending invites and retain history. On backend restart, cancel interrupted unscored rounds without inventing results. Reconcile stale seats with a bounded reconnect window, honor earlier expiries, restore the last persisted preset when available and clear readiness.

### Implementation boundaries

- Extend the existing Clerk-authenticated WebSocket provider and server with strict room message schemas. Keep the single-process model. Check identity, membership, host authority and round ID on every relevant operation. Bind readiness and inputs to the current round or lobby revision so delayed messages cannot start or alter another round.
- Reuse `backend/src/rooms.ts`, `invites.ts`, `games.ts`, `stats.ts` and the Prisma singleton. Extend the existing duel-only availability checks to cover room membership. Reuse the scoring and passage modules while keeping room placement and DNF rules distinct from duel forfeits.
- Keep transient lobby preferences and readiness in server memory. Persist seats, reservations, invitations, round settings, phases and results using the existing schema. No migration is anticipated. Recheck installed docs and both lockfiles before implementation.
- Use the four references in `frontend/prompt-assets/` for header spacing, controls and focused typing. There is no room mockup. Define new tokens in `globals.css` first. Keep actions keyboard-accessible, honor reduced motion and announce roster changes without announcing every keystroke.

## Invariants Touched

- **1** Local edits render immediately. Incoming invitations never take focus.
- **2–3** The server owns the versioned passage, seed, countdown, clock, scores and placements.
- **4** Strict Zod schemas validate both directions at every REST and WebSocket boundary.
- **5** Each played round follows waiting → countdown → active → finished. Commit all results and the finished phase together exactly once.
- **6** Reuse the responsive shell, typing primitives and design tokens.

## Steps

- [x] Define room commands, snapshots, participant permissions and shared room/duel availability checks.
- [x] Connect creation, joining, invitations, roster broadcasts, seat expiry, host transfer and closure.
- [x] Implement lobby settings, readiness, synchronized starts, race progress, reconnect and restart recovery.
- [x] Finalize room placements and stats atomically. Support repeat rounds with fresh seeds.
- [x] Add tokens, navigation, room entry and sharing, invitations, lobby, race and results UI.
- [x] Run verification, record evidence and update this plan and the index.

## Verification

- [x] Run `npm run lint`, `npm run typecheck` and `npm run build` in both apps. Run backend `npm run test:db`, frontend `npm test`, `npm run test:auth`, `npm run test:social`, both duel suites and dedicated room tests. Build the backend before browser tests and run database-backed suites sequentially on local Prisma Postgres.
- [x] Test two, three and six players, a seventh joiner and an unrelated viewer. Race the last seat across code, link and invitation. Check sign-in redirects, blocked pairs, five-minute expiry boundaries, closure, duplicate tabs, simultaneous duel acceptance and unauthorized host actions.
- [x] Verify readiness resets, stale commands, double Start, countdown cancellation, identical passages, all presets, late and replayed input, corrections, shared placements, all-DNF rounds and one result per competitor.
- [x] Test host departure in every phase, friend priority, seat-order ties, reconnect just before and at expiry, capped grace, completed players leaving, empty-room closure and process restart. Confirm a second round keeps the code, changes the seed and refreshes Room stats exactly once.
- [x] Exercise multiple browser contexts at 1440px and 390px against the references. Check six long handles, compact roster, mobile input, keyboard-only operation, reduced motion and uninterrupted solo focus.

## Result

Implemented private rooms on the existing authenticated socket. One live backend
process owns each database. A queue per room orders commands, key arrivals and
clock events. User locks serialize seat claims with duel acceptance. A lobby
revision protects settings and starts, and each race uses a new game ID.

The server sends each player their own edits and sends progress summaries to
other members. A frozen participant list handles departures and DNF results.
The existing atomic result write and Room profile queries provide placements,
wins and personal bests. No migration or new dependencies were needed.

The first authenticated connection after a restart reconciles open rooms.
Unscored games are discarded, the latest persisted preset is restored and
reservations are bounded by the previous expiry, game deadline and ten seconds.
Session storage holds a pending link in the opening tab through sign-in and
onboarding. A player must still choose Join.

### Verification on 2026-12-15

Node 24.11.1, npm 11.6.2, Prisma ORM 7.10.1 and Next.js 16.5.1.
Run database suites sequentially on local Prisma Postgres. Build the backend
before the browser suites, start both apps and set `CLERK_TEST_EMAIL` as in
[plan 04](04-clerk-onboarding.md). Set `ROOM_SCREENSHOTS=1` to capture the
desktop and mobile layouts in ignored `frontend/coverage/`.

| Directory | Command | Observed output |
| --- | --- | --- |
| both | `npm run lint` | `eslint .`, exit 0 in each |
| both | `npm run typecheck` | `tsc --noEmit`, exit 0 in each |
| backend | `npm run build` | `tsc`, exit 0 |
| backend | `npm run test:db` | `pass 29`, `fail 0`, `duration_ms 198023.4061` |
| backend | `npm run test:duel` | `tests 4`, `pass 4`, `fail 0`, `duration_ms 44507.5077` |
| backend | `npm run test:rooms` | `tests 9`, `pass 9`, `fail 0`, `duration_ms 85995.016` |
| frontend | `npm run build` | `Compiled successfully in 7.5s`, `Generating static pages using 14 workers (13/13)`, `◐ /rooms` |
| frontend | `npm test` | `tests 7`, `pass 7`, `fail 0` |
| frontend | `npm run test:auth` | `Clerk, practice and player onboarding`, `pass 1`, `fail 0` |
| frontend | `npm run test:social` | `Friends, profiles and completed practice`, `pass 1`, `fail 0` |
| frontend | `npm run test:duel` | `desktop and mobile challenge, solo focus, race and consented rematch`, `pass 1`, `fail 0` |
| frontend | `npm run test:rooms` | `six seats, uninterrupted practice, shared passage and room standings`, `pass 1`, `fail 0`, `duration_ms 70729.9583` |

The final database suite includes the additional mixed room and duel inbox
test added after the dedicated room suite. It covers retries after countdown
cancellation, invitation ordering and sender departure.

Chrome checked a real Clerk session, the guest link through sign-in and
onboarding, and six isolated browser contexts. The contexts used one development
login with separate synthetic socket players and fixture friend lists. Gameplay
and result writes ran against the built server code and local PostgreSQL. Two
players finished and four withdrew. Both finishers returned to the same code.
Reviewed lobby, typing and standings at 1440×900 and 390×844 against the four
references. Verified keyboard entry, six 20-character names, mobile input,
reduced motion, and an invitation arriving during focused practice. Separate
Clerk accounts, hardware phone keyboards and production latency were not tested.

Initial runs exposed a missing test email, a socket wait timeout under load and
a duel cleanup hook using an older backend build. Used the documented Plan 04
test account, cleaned the two leftover synthetic players and their fixture games,
rebuilt and reran in isolation. The pg concurrent-query deprecation and Node
module-type warning for the solo engine remain non-fatal.

## What We Learned

Room membership changes can cross in-flight keystrokes. The client keeps its
newer sequence on a roster update and restores the server sequence on reconnect.
The first browser run timed out before standings. The fixture now waits for
seat releases and drains the room queues before database cleanup.

Proposed AGENTS.md addition — Build the backend before multiplayer browser tests and drain room timers and queued work before deleting test fixtures.
