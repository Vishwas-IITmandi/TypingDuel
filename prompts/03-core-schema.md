# 03 — Core schema for players, friends and typing history

**Status** done

Approved and implemented on 2026-12-15.

## Scope

- Implement eight Prisma models, a reviewed PostgreSQL migration, the generated client, backend queries for stats and history, and database tests using synthetic players.
- Exercise persistence rules with transactions and test fixtures. Defer Clerk, public endpoints, the live match server, UI, public rankings and deployment. Gameplay decisions below guide the schema and later feature plans.

## Goal

Players can find each other by a unique public tag, send and receive friend requests, and sort their own lifetime results separately for solo practice, friend duels and multiplayer rooms.

## Design & Decisions

### Confirmed requirements

- Keep all three categories distinct. Each player has personal stats and sortable all-time scores in each.
- Support mutual friendships and friend requests by unique user tag. Friends should be eligible for game invites.
- Design player identity independently of the later Clerk sign-in flow.

### Decisions agreed on 2026-12-15

- Players choose a unique, case-insensitive @username during onboarding. @Vishwas and @vishwas identify the same player. Display names can repeat. Friendships and game history reference a permanent internal user ID so a tag change cannot break them.
- Track a separate all-time personal best for each player, category (solo, duel, room), mode and target (15/30/60 seconds or 10/25/50 words). That gives 18 possible records per player today. Keep the full history sortable within each category, with optional preset filters.
- Completed fresh solo tests scored locally count toward the signed-in player's personal stats and personal bests. Duels and room games require server-verified results. Only server-verified results may enter future public leaderboards. Record verification status per result.
- Save completed same-passage solo retries in history as practice. Exclude them from personal bests. Discard abandoned solo runs.
- Find a player by exact, case-insensitive tag. Allow one pending request per pair and reject self-requests and duplicates in either direction. The recipient must explicitly accept or decline. The sender can cancel. Either friend can unfriend. Friends can view each other's profiles and head-to-head statistics.
- Each player can independently block the other. Blocking removes the friendship, cancels pending requests and direct invitations between the pair, and prevents new ones in both directions while either block remains. Unblocking never restores a friendship.
- Only friends can send direct duel or room invitations. Rooms are private by default. Hosts can share a join code or link with friends and non-friends. Defer public matchmaking.
- A room holds at most six people in total, including the host. The future match UI should show a compact side roster with each player's avatar and @username and the current player count out of six. This is a requirement for the multiplayer UI, outside this schema implementation.
- Future profile and roster preferences include profile pictures, custom avatars and a subtle indicator beside the current host.
- When a host leaves, prioritize a connected room member who is an accepted friend of the departing host. Choose the earliest joiner among eligible friends, otherwise the earliest connected remaining member. Use seat number to break identical join times. Transfer ownership without interrupting the round.
- An explicit departure triggers immediate transfer. For a connection drop, reserve ownership during the 10-second grace period (capped at round end during active play). If the host reconnects in time, no transfer occurs. Once ownership transfers, returning does not restore it. If nobody is connected, wait for a remaining member to reconnect or for all reserved seats to expire before closing an empty room.
- A single room code lasts across rounds. Players can join between rounds and the host can change settings then. Each round and duel rematch creates a new game with a fresh seed. Close the room when everyone leaves, invalidate its code and pending invites, and preserve all historical results.
- No penalty for leaving before active play. During play, allow up to 10 seconds to reconnect, capped at round end. The official timer continues. A missed deadline means a duel forfeit and opponent win, or a room DNF (did not finish) with no placement. Intentionally quitting an active duel forfeits immediately. A disconnect after finishing does not change the result.
- Count forfeits in duel win/loss statistics. Exclude forfeited and unfinished performances from average WPM, average accuracy and personal bests.
- In timed duels and room rounds, rank finishers by highest server-calculated net WPM. In competitive word races, rank finishers by shortest elapsed time from the shared start. Require each word to be correct before advancing, including the final word. Corrected mistakes still reduce accuracy. Solo practice keeps its existing input rules.
- For both competitive modes, break ties using higher accuracy. Compare official values before display rounding. If still tied, record a duel draw or shared room placement. Never use result arrival order to break a tie.
- Everyone can see a player's tag, display name and avatar. Friends can also see personal bests, average WPM and accuracy, win/loss statistics, their own shared head-to-head record and online status. Only the player can browse their complete history. Participants can see results of matches they played together. Defer customizable privacy settings.
- Direct duel invitations expire after 60 seconds and room invitations after five minutes. An expired invitation cannot be accepted. Shared codes and links last until room closure. Friend requests have no automatic expiry.

### Existing project constraints

- The backend already uses Prisma ORM 7.10.1 with the PostgreSQL adapter. Reuse backend/src/db.ts and configure DATABASE_URL outside Git. No development database has been selected yet.
- [Plan 02](02-solo-typing-home.md) defines local, unofficial solo scores and six presets. Accuracy includes corrected errors, so retain scored attempts and mistakes separately from final character counts.
- The home page generates a fresh word sequence for a new test and deliberately reuses the prior seed for Retry.

### Approved Prisma data model

The eight models below implement the agreed product rules. Use UUIDs for identifiers, UTC instants with millisecond precision for timestamps, and explicit foreign keys. A question mark marks a nullable field. A pair of fields listed as a key must be unique together.

| Model | Responsibility |
| --- | --- |
| User | Stable internal ID, unique normalized public tag, editable display name, optional avatar reference and creation time. Use internal IDs for all relations. |
| Friendship | One row per pair of users, with the requester, pending or accepted state and timestamps. Order the two IDs consistently so reciprocal requests cannot create duplicates. Prevent self-requests. |
| UserBlock | One row per blocker and blocked player, unique in that direction, with creation time. |
| Room | Current host, unique join code, creation and closure times. A shared link uses the same code. Update the host and departing membership atomically. |
| RoomMember | Current room, player, seat number and join time. Enforce one seat per player per room, unique seats per room and a database check limiting seats to 1–6. |
| GameInvite | Sender, recipient, duel or room target, status, creation and expiry times. Keep these distinct from friend requests. |
| Game | One solo run, duel or room round. Record category, time or word mode, target, seed, word list version, scoring version, timing and whether this was a same-passage retry. Link room rounds to the room with a unique round number within that room. |
| GameResult | One row per game and player, independent of current room membership. Record outcome, completion and verification status, net and raw WPM, accuracy, consistency, elapsed time, scored attempts, mistakes, character counts and multiplayer placement where applicable. |

Use the same seat allocation for hosts, invites, links and codes. Claim seats atomically so simultaneous joins cannot exceed the cap. Reserve a disconnected player's seat during the grace period. The server tracks live connection state and broadcasts the roster using profile data. Keep round participants fixed when play starts.

Keep result history as the source for best scores, averages, play counts, duel wins and room placements. Query by player, category and optional preset. Exclude unfinished results from personal records. Keep local practice scores distinguishable from server-verified scores. Avoid storing typed text or raw keystrokes.

Use [explicit relations](https://www.prisma.io/docs/orm/v7/prisma-schema/data-model/relations/many-to-many-relations) for player-specific data and [compound uniqueness](https://www.prisma.io/docs/orm/v7/prisma-client/special-fields-and-types/working-with-composite-ids-and-constraints) for each game/player and ordered friend pair.

### Field and index reference

| Model | Fields | Keys and lookup indexes |
| --- | --- | --- |
| User | id, tag, displayName, avatarRef?, createdAt, updatedAt | Primary id, unique tag. Store lowercase without the display prefix @. Reject empty and noncanonical tags in PostgreSQL. |
| Friendship | lowUserId, highUserId, requestedById, status, requestedAt, acceptedAt? | Primary pair (lowUserId, highUserId). Index each side with status and requestedAt for inbox and friends lists. |
| UserBlock | blockerId, blockedId, createdAt | Primary pair (blockerId, blockedId). Index blockedId for reverse checks. |
| Room | id, hostId?, joinCode, createdAt, closedAt? | Primary id, unique joinCode, index hostId. No host after closure or while waiting for a remaining player to reconnect. |
| RoomMember | roomId, userId, seat, joinedAt, reservedUntil? | Primary pair (roomId, userId), unique (roomId, seat), index userId. |
| GameInvite | id, senderId, recipientId, kind, roomId?, mode?, target?, acceptedGameId?, status, createdAt, expiresAt, respondedAt? | Primary id, unique acceptedGameId for the game created by an accepted duel invite. Index (recipientId, status, expiresAt), (senderId, recipientId, status) and (roomId, status). |
| Game | id, category, mode, target, roomId?, roundNumber?, seed, wordListVersion, scoringVersion, isRetry, phase, createdAt, startedAt?, deadlineAt?, finishedAt? | Primary id, unique (roomId, roundNumber), index (category, mode, target, finishedAt). |
| GameResult | gameId, userId, completion, outcome?, verification, placement?, recordedAt, elapsedMs?, netWpm?, rawWpm?, accuracy?, consistency?, attempts?, mistakes?, correct?, incorrect?, extra?, missed? | Primary pair (gameId, userId). Index (userId, recordedAt descending, gameId) and (userId, completion, netWpm descending, accuracy descending). |

All player references point to User, including both sides of social relationships, the requester, host, sender and recipient. Room references point to Room and gameId points to Game. Use distinct Prisma relation names where multiple fields reference User. Restrict deletion of users or games with history. Closing a room releases seats without deleting its games. Keep online presence in the live server and avatar references in User. No authentication credentials are needed for these models.

### Enums

| Field | Allowed values |
| --- | --- |
| Friendship.status | PENDING, ACCEPTED |
| GameInvite.kind | DUEL, ROOM |
| GameInvite.status | PENDING, ACCEPTED, DECLINED, CANCELLED, EXPIRED |
| Game.category | SOLO, DUEL, ROOM |
| Game.mode and GameInvite.mode | TIME, WORDS |
| Game.phase | WAITING, COUNTDOWN, ACTIVE, FINISHED |
| GameResult.completion | COMPLETED, DNF, FORFEIT, ENDED_EARLY |
| GameResult.outcome | WIN, LOSS, DRAW |
| GameResult.verification | LOCAL, SERVER_VERIFIED |

### Data integrity and transaction boundaries

- **Social graph.** Require lowUserId < highUserId and requestedById to match one endpoint. An accepted friendship must have an acceptance time. Decline, cancellation and unfriending remove the pair. Reject self-blocks and self-invites. Serialize competing changes for the same pair so a concurrent acceptance cannot bypass a block.
- **Invitations.** A duel invite carries a mode and target and creates its game upon acceptance. A room invite references an existing room and uses its settings. Require exactly one of those shapes. Accept once in a transaction that verifies the recipient, friendship, blocks, pending status and server time strictly before expiry. For rooms, also check availability and claim a seat in that transaction. A delayed task marking rows expired cannot extend validity.
- **Rooms.** Require seats 1–6 and positive round numbers. Only room games have a room and round number. Serialize changes to a room so joins, host transfer and closure respect the roster. A host must occupy a seat while assigned. Invitations never reserve seats.
- **Game settings.** Check TIME targets against 15, 30, 60 and WORDS against 10, 25, 50 for games and duel invites. Only solo games can be retries. Use a PostgreSQL bigint for the unsigned 32-bit seed (0–4294967295) generated by the existing engine. Persist word-list and scoring versions alongside it.
- **Finalization.** The server enforces ordered multiplayer transitions. Commit the finished phase and all results together, with one participant for solo, two for a duel and two to six for a room. Save a completed local solo test directly as finished. Use a stable game ID across submission retries. Prevent duplicate writes and never accept a client claim of server verification.
- **Results.** Store counts, placement and milliseconds as integers, speeds and percentages as decimals with six fractional digits. Limit percentages to 0–100, counts and speeds to nonnegative values, mistakes to attempts, and completed durations to positive values. Require completed performance metrics. Leave missing metrics null on unfinished attempts. A DNF has no placement. If a forfeit ends a duel before the winner finishes, use ENDED_EARLY and WIN for that player. Preserve any already completed score. Solo and room rows use null outcome and room standings use placement.
- **Ownership.** Put row-local checks in the migration and cross-row rules in backend transactions. Future APIs must authorize the viewer before exposing history or presence. Tests in this plan verify persistence and query behavior with synthetic identities. Network behavior and UI checks belong to their feature plans.

### Queries and approved defaults

- Join GameResult to Game by gameId. Filter by user, category and optional preset. Support sorting by date, net WPM or accuracy in either direction, with a stable game ID tiebreaker and missing values last. List fresh attempts and retries distinctly.
- For personal bests select completed, non-retry runs from finished games. Require server verification outside solo. Partition by user, category, mode and target. Rank by net WPM descending, accuracy descending, then earliest achievement and game ID. Return the winning game and date for each populated combination. Leave unplayed presets empty. This avoids 18 mutable score columns and keeps an improvement in one preset independent of all others.
- Calculate average speed and accuracy from completed runs, including completed practice retries. Count duel wins, losses and draws from outcome, including forfeits. Use shared duel IDs to compute head-to-head records. Derive room wins from first-place finishes, including ties. Show attendance and DNF separately.
- Competitive word races have a three-minute limit from the shared start, stored as deadlineAt. Players still unfinished at the deadline receive DNF. If neither duelist finishes and neither forfeits, award no win. Solo word tests remain untimed. The server default can change without a schema migration.

### Prisma workflow

Use a dedicated [local Prisma Postgres](https://www.prisma.io/docs/local-development/postgres) development instance with the installed Prisma 7 CLI. Keep the direct PostgreSQL URL in the ignored backend/.env. Preserve the existing adapter and generator. Use a separate shadow database for migration checks. No hosted database or deployment is required for review. Validate concurrency separately on a full PostgreSQL development instance if the local engine serializes connections.

From backend/ run `npx prisma validate`, then `npx prisma migrate dev --name core_schema --create-only`. Review the SQL and add the PostgreSQL checks following the [Prisma migration workflow](https://www.prisma.io/docs/orm/v7/prisma-migrate/workflows/customizing-migrations). Apply with `npx prisma migrate dev`, regenerate the client and verify migration status. Commit the schema and migration together when the user requests a commit. Never edit the generated client.

## Invariants Touched

- **1–3** Keep input local. The server owns official scoring, timing and deterministic multiplayer word sequences.
- **4–5** Validate any future external input with Zod. Preserve waiting → countdown → active → finished for matches.
- **6** No UI changes planned.

## Steps

- [x] Record agreed product decisions and separate proposed implementation defaults.
- [x] Obtain approval for the schema and verification scope.
- [x] Set up local Prisma Postgres for development, define models, constraints and indexes and review migration SQL.
- [x] Apply the migration in development, regenerate Prisma Client and test with synthetic players and games.
- [x] Implement and test backend history, personal best and summary queries. Verify database constraints separately from future live-server behavior.
- [x] Record verification and update this plan and index.

## Verification

- [x] From backend/ run npx prisma validate, npx prisma migrate status, npx prisma generate, npm run lint, npm run typecheck and npm run build. Record actual output.
- [x] Test case-insensitive tag collisions, self and reciprocal requests, acceptance and duplicate result writes.
- [x] Check profile visibility for a stranger, friend and owner. Test acceptance immediately before and at each invite expiry, plus room closure before expiry.
- [x] Check cancellation, decline, unfriending, independent blocks, invitation cancellation and friend-only direct invites. Check room access by code and link for non-friends.
- [x] Count the host toward six seats. Race two players for the last seat, reject a seventh join through every entry path, prevent duplicate seats and verify reconnects reclaim the original seat.
- [x] Check immediate and delayed host transfers, friend priority over earlier non-friends, multiple friends, no friends, no connected members, and returns before and after transfer. Confirm the round continues with a single host.
- [x] Verify room closure preserves prior rounds. Check grace deadlines, forfeits, DNF exclusions, completed results and win/loss statistics.
- [x] Use fixtures to check stored timed and word-race rankings, accuracy after corrections, rounding, exact draws and shared placements. Defer live enforcement of mandatory correction and reconnect timers to the match server plan.
- [x] Check all 18 personal bests independently for multiple players, category history sorting, ties, unfinished games, retries, repeated rounds and local versus official results.

## Result

Implemented all eight models and reviewed the generated SQL before applying
`20261214201954_core_schema`. The migration adds row-level PostgreSQL checks.
Backend transactions serialize social changes and room membership, claim seats,
transfer ownership, and finalize games and results atomically. The active server
retains the participant list returned by `startGame` so roster changes do not
change who played. An expired reservation can be swept by `updateRoster` or
processed by a late join. Links and manual entry supply the same join code.

The stats module reads finished results for history, personal bests, profiles,
shared results, head-to-head records and summaries. A replay of a solo game ID
is rejected as a duplicate. Practice retries with their own IDs count toward
averages but cannot replace a best. No raw typing data is stored.

The ignored `backend/.env` uses the direct connection and distinct shadow
connection for the local Prisma instance `monkeyduel-core`. If stopped, run
`npx prisma dev start monkeyduel-core` from `backend/`. The second, temporary
PostgreSQL 18.7 instance used for concurrency checks was stopped after testing.
No application dependencies changed.

### Verification on 2026-12-15

Commands ran in `backend/` with Node 24.11.1 and npm 11.6.2. All final commands exited 0.

| Command | Observed output |
| --- | --- |
| `npx prisma validate` | `The schema at prisma\schema.prisma is valid 🚀` |
| `npx prisma migrate dev --name core_schema --create-only` | Created `prisma/migrations/20261214201954_core_schema/migration.sql`. Reviewed enums, field types, indexes and foreign keys, then added check constraints. |
| `npx prisma migrate dev` | `Applying migration` `20261214201954_core_schema`, then `Your database is now in sync with your schema.` |
| `npx prisma generate` | `✔ Generated Prisma Client (7.10.1) to .\src\generated\prisma in 159ms` |
| `npx prisma migrate status` | `1 migration found in prisma/migrations` and `Database schema is up to date!` |
| `npm run lint` | `eslint .`, exit 0 |
| `npm run typecheck` | `tsc --noEmit`, exit 0 |
| `npm run build` | `tsc`, exit 0 |
| `npm run test:db` on Prisma Postgres | `tests 12`, `pass 12`, `fail 0`, `skipped 0`, `duration_ms 20422.0445` |
| `npx prisma migrate deploy` on isolated local PostgreSQL 18.7 | `All migrations have been successfully applied.` |
| `npm run test:db` on PostgreSQL 18.7 | `tests 12`, `pass 12`, `fail 0`, `skipped 0`, `duration_ms 8402.7401` |

Two simultaneous PostgreSQL queries returned distinct backend process IDs.
The suites raced the last seat, concurrent invite acceptance, and a block
against friend acceptance. Both databases had zero rows in each of the eight
application tables after fixture cleanup. An initial host-transfer test expected
the first non-friend while a friend remained eligible. Removing that friendship
from the fallback fixture fixed the test on both databases.

Verification used synthetic identities, stored performances and controlled
server clocks. Clerk, external authorization and Zod boundaries, network play,
live scheduling, mandatory correction, presence, UI, public rankings and
deployment remain outside this plan.

## What We Learned

Direct invite acceptance must check expiry after acquiring the pair and room
locks. Host transfer must use the current friendship graph and preserve seat
order for identical join times. A delayed expiry task must not let a new join
revive an empty room. Tests cover all three cases.

Proposed AGENTS.md addition — Run `npm run test:db` from `backend/` after persistence changes and repeat concurrency checks on a dedicated full PostgreSQL instance.
