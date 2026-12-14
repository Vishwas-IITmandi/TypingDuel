# 05 — Friends and player profiles

**Status** done

Approved for implementation on 2026-12-15. Use the existing local development database.

## Scope

- Find a player by exact @username, manage requests, view friends, unfriend, block and unblock.
- Open your own profile or another player's profile. Show statistics according to the relationship rules in [plan 03](03-core-schema.md).
- Save completed signed-in solo tests so players can see real progress on their profiles.
- Defer profile editing, custom avatar uploads, sortable lifetime history, presence, push notifications, game invitations and live matches.

## Goal

Two players can become friends without sharing an email address. After acceptance, each can see the other's personal bests and shared duel record. Removing or blocking a friend revokes access to those stats. A player can finish a solo test and see the result reflected on their own profile after reload.

## Design & Decisions

### Friends

- Use the existing people icon for Friends and add Profile to the account menu. Provide direct links between both screens and back to practice. Keep guest practice and the current setup flow intact.
- On `/friends`, show a labeled exact-tag search, accepted friends, incoming requests with a count, sent requests and a separate blocked list. Accept one optional @ and ignore case and surrounding whitespace. No partial matches, player directory or email lookup.
- Show the action that matches the relationship. Only recipients can accept or decline, only senders can cancel and either friend can unfriend. Confirm removal and blocking. Explain that blocking also cancels requests and direct invitations. Only show blocks the viewer created. Unblocking never restores a friendship.
- Refresh on navigation, focus, manual refresh and successful changes. Disable repeated submissions while pending. On a conflict, reload the current relationship and explain what changed. Handle empty lists, missing players, errors and retry without stealing focus.

### Profiles

- Use one profile view for `/profile` and `/profile/[tag]`. Show the display name, canonical @username, avatar or initial and relevant friendship controls. Give signed-in players without a tag a path to finish setup.
- Follow [plan 04](04-clerk-onboarding.md) for Clerk session handling. Protect the screens inside Suspense. Restrict this first release to onboarded players. Other players can see identity only until a request is accepted.
- Show owners and accepted friends separate Solo, Duels and Rooms summaries with plays, average WPM, accuracy and bests by preset. Include duel outcomes, room wins and unfinished rounds where applicable. Show head-to-head results from the viewer's perspective on a friend's profile. Use clear empty states when no results exist. Keep individual test history private.
- Reuse the shell, controls and dialog primitives. Use the four references in `frontend/prompt-assets/` for header spacing, focus mode, mobile navigation and confirmations. There is no dedicated friends or profile mockup. Use compact rows and stack actions on small screens.

### Data and privacy

- Extend the authenticated Express router in `backend/src/app.ts`. Resolve the acting player from the verified Clerk session for every request. Use the existing Prisma singleton, schema and pair locks. No migration is expected.
- Use `GET /api/friends` for the viewer's lists and `POST /api/friends` with only a target tag and action for changes. Reuse `findPlayer` and `changeFriendship` in `social.ts`. Reject self-actions, duplicates and invalid transitions. A reciprocal request requires explicit acceptance.
- Use `GET /api/profile` for self and `GET /api/profile/:tag` for exact lookup. Reuse `stats.ts` and check relationship visibility on the server on each read. Return only allowed fields. Omit internal IDs, Clerk details, raw games and other players' lists. Keep responses private and uncached. Discard stale reads on navigation and account changes.
- Post a bounded result to `POST /api/solo` after completion. Use `saveSolo` in `games.ts`, one stable run ID per attempt and the same signed-in player from start to finish. Send metrics and passage metadata only. Enforce valid presets, finite measurements and consistent counts. Mark scores local and exclude same-passage retries from bests. Skip guests and abandoned tests. Show save failures with a safe retry. Keep the report and next test immediately available.

## Invariants Touched

- **1** Keep input, scoring feedback and restart local. Social controls stay out of focused typing.
- **2, 3, 5** Preserve deterministic passages, match phases and server authority. Solo results cannot create verified competitive scores.
- **4** Validate request parameters, bodies, success responses and errors with strict Zod schemas on both sides of REST. No WebSocket changes.
- **6** Define any additional visual values in `globals.css` before building components.

## Steps

- [x] Add authenticated player resolution, list queries, relationship actions and profile responses with API tests.
- [x] Connect signed-in solo completion to the existing storage helper and test retry and identity handling.
- [x] Add tokens, navigation, protected pages and session-aware API clients.
- [x] Build Friends, including search, requests, confirmations and blocked players.
- [x] Build the shared profile, summary and personal best views with relationship-aware controls.
- [x] Run the checks below, record actual output and update this plan and the index.

## Verification

- [x] Run `npm run lint`, `npm run typecheck` and `npm run build` in both apps on Node 24. Run `npm run test:db` in backend against development PostgreSQL and `npm test`, `npm run test:auth` and `npm run test:social` in frontend.
- [x] Exercise two players and a third unrelated viewer. Check missing sessions, unfinished setup, forged identity, exact lookup, duplicate and crossed requests, cancel, decline, accept, removal, mutual blocks and unblock. Verify actual API fields before and after access changes.
- [x] Check category separation, head-to-head direction, empty stats, local versus verified results, retries, repeated submissions, stale responses, account switches and network failures. Confirm guest runs and abandoned runs create no records.
- [x] Check keyboard navigation, visible focus, Escape, long tags, touch targets and overflow at 1440px and 390px against the references. Verify search input never starts typing practice.

## Result

Friends and profiles are available from the home header and account menu. Search opens a profile with the actions allowed by the current relationship. A profile uses the player's initial. Only owners and accepted friends see summaries and per-preset bests. The API computes access and excludes game IDs and raw history. The server keeps solo submissions local in verification status. No schema, dependency or database connection change was required.

The running local Prisma development instance `monkeyduel-core` used `localhost:51214/template1` and had two player rows both before and after testing. No hosted data was accessed or moved. See [plan 03](03-core-schema.md) for the local start command. Both .env files are ignored.

### Verification on 2026-12-15

Node 24.11.1, npm 11.6.2. All final commands exited 0.

| Location | Command | Observed output |
| --- | --- | --- |
| Both | `npm run lint` | `eslint .`, exit 0 in each |
| Both | `npm run typecheck` | `tsc --noEmit`, exit 0 in each |
| Backend | `npm run build` | `tsc`, exit 0 |
| Frontend | `npm run build` | `Compiled successfully in 1359ms`, `Generating static pages using 12 workers (11/11) in 1282ms` |
| Backend | `npm run test:db` | `tests 19`, `pass 19`, `fail 0`, `skipped 0` |
| Frontend | `npm test` | `tests 7`, `pass 7`, `fail 0`. Existing Node module-type warning for engine.ts. |
| Frontend | `npm run test:auth` | `Clerk, practice and player onboarding`, `pass 1`, `fail 0` |
| Frontend | `npm run test:social` | `Friends, profiles and completed practice`, `pass 1`, `fail 0` |
| Root | `Invoke-RestMethod http://localhost:4000/health` | `{"status":"ok"}` |

Browser checks use the local servers and CLERK_TEST_EMAIL from [plan 04](04-clerk-onboarding.md). Set SOCIAL_SCREENSHOTS to 1 for optional screenshots in ignored frontend/coverage. Compared the desktop and mobile shell to the references at 1440×900 and 390×844, including a 20-character tag, incoming requests, empty and populated stats, keyboard search and Escape focus restoration.

The browser used one real Clerk development account for reads and sign-out. Tests simulated a second player, changes to relationships, a stale profile response after blocking, a failed save and a retry. Guest completion and an abandoned signed-in run sent no save. Real writes, privacy, category separation and account isolation were tested through Express and local PostgreSQL with signed synthetic sessions. Switching directly between two live Clerk accounts was not exercised.

An initial backend type error and frontend hook lint findings were fixed. Clerk testing required network access outside the sandbox. Browser testing found ambiguous text selectors and a duplicate save during development effect replay. The final test asserts one initial save attempt, a manual retry with the original ID and a separate ID for same-passage practice.

## What We Learned

A lost response and a deliberate practice retry have different meanings. Reuse the existing in-flight promise on effect replay and keep duplicate delivery safe on the server.

Proposed AGENTS.md addition — Reuse the run ID when retrying delivery of a score and assign a new ID when the player retries the passage.
