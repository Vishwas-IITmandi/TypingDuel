# 08 — Learn Google Cloud and deploy MonkeyDuel

**Status** approved

Approved on 2026-12-15 for implementation in a fresh chat. This is a guided, multi-session plan. Start at the first unchecked step. Never run the whole plan in one turn.

## Scope

- Prepare a small, monitored release with the Next.js frontend on Vercel, the Node.js backend on Google Cloud and a separate production PostgreSQL database.
- Teach cloud and system design through real MonkeyDuel decisions, short experiments and conversations. Assume little Google Cloud experience and no prerequisite videos.
- Keep the local setup working. Leave multi-region hosting, automatic scaling and optional learning experiments outside the first release.

## Goal

Two friends on different networks can sign in, race, reconnect and see accurate results. The owner can explain where a keystroke goes, estimate the bill, diagnose an outage, deploy an update and recover safely. Start with an invited group. Decide whether to open access after observing that release.

## Design & Decisions

### Instructions for the next chat

1. Read `AGENTS.md`, this file and its checkpoint. Check the actual repository state. If approval is pending, resolve it before implementing. Begin with conversation only.
2. Cover **one small decision or action per turn**. Start with a concrete question about MonkeyDuel. Define new terms in plain language, show one small diagram or example, and recommend a default with its downside. Ask at most two questions, then wait. Use the learner's answer to choose the next step.
3. Before a hands-on change, show what it changes, where it runs, expected cost, how to check it and how to undo it. Label commands Windows PowerShell, Cloud Shell or Linux VM. Start with the console for unfamiliar concepts. Let the learner choose to drive or watch. Do authorized work together and stop to discuss the observed result before moving on.
4. Recheck current documentation, project skills, pinned versions, account context and provider pricing at the relevant step. Never ask for secrets in chat. Obtain explicit approval for a specific spend, publication, DNS change or destructive operation before carrying it out. Record the approved scope once.
5. Check off a step only with evidence. Update the checkpoint after each session with decisions, costs, safe resource names, what worked, open questions and the next action. Leave a failed step open and explain the failure before retrying. Never store keys, tokens, connection strings or private logs here.

### First conversation

Show this map. Ask the learner to follow one keystroke from the keyboard to the other player.

```text
Browser ── loads the page ────────────────────> Vercel / Next.js
        ├─ signs in ─────────────────────────> Clerk
        └─ sends authenticated requests ─────> Google Cloud / Node.js
           and live typing over WebSocket        ├─ memory holds the race clock and edits
                                                  └─ PostgreSQL holds seats and final scores
```

Ask these two questions and wait.

- What monthly amount would you be comfortable spending, and in which currency? Default to zero new spending while we learn locally.
- Who will play first and where are they located? Default to a private trial with two friends in one region near the players.

Explain how the answers affect cost and latency. Save domain ownership, billing setup and database selection for later conversations.

### Recommended starting architecture, subject to budget

- **Backend** — One Compute Engine virtual machine, meaning a rented Linux computer. Run one Node.js 24 process under a service manager with a reverse proxy for HTTPS and secure WebSockets. This is easy to reason about, but we own patching and accept maintenance downtime. Agree on that tradeoff before provisioning.
- **Why one process?** Read `backend/src/duel/live.ts`, `match.ts`, `rooms.ts` and `lobby.ts`. Each process has its own players, timers and sockets. On first authenticated connection, recovery can cancel another process's unfinished games. Never point a second live process, preview or test server at the same game database. This includes overlapping releases.
- **Alternative to discuss** — [Cloud Run supports WebSockets](https://docs.cloud.google.com/run/docs/triggering/websockets), but connections time out and reconnects can reach another instance. [An instance limit can be exceeded briefly](https://docs.cloud.google.com/run/docs/configuring/max-instances). Revisit Cloud Run after designing exclusive match ownership and recovery.
- **Data** — Price [Cloud SQL for PostgreSQL](https://docs.cloud.google.com/sql/docs/postgres/connect-compute-engine) near the VM against a lower-cost managed PostgreSQL option with tested backups. Compare ongoing charges, connection limits, latency, recovery and operational effort. Choose together. Keep development data and identities separate.
- **Frontend** — Use a stable Vercel origin and a separate API hostname. The browser connects directly to the backend for both HTTPS and `wss://<api-host>/duel`. Rooms and duels share that socket. Keep previews isolated.

## Invariants Touched

- **1–3** Local edits stay immediate. One server owns each match, passage, seed, timer, score and placement. Discuss how network latency affects perceived and official finish times.
- **4–5** Keep Zod validation, authenticated identity and exact origin checks. Preserve waiting → countdown → active → finished and one atomic result write. An interrupted unscored game must never become a fabricated result.
- **6** Keep the token-based UI. Check desktop and mobile if deployment changes affect visible behavior.

## Steps

Each checkbox can span several turns. Discuss the question in italics before implementation.

- [x] **1. Understand the system.** *What survives a backend restart?* Trace a room join, an edit and a finish through the code. Record the budget, audience, region candidates, expected simultaneous players, acceptable downtime and data loss. No cloud changes.
- [ ] **2. Make a clean build reproducible.** *Why can a local build work while a cloud build fails?* Inspect Git status, tracked migrations, untracked Plan 07 files and remote configuration. Preserve local work. Agree on a private source and release workflow before pushing anything. Check both lockfiles and installed docs. Build from a clean copy with Node 24 and separate npm installs.
- [ ] **3. Prove the frontend build.** *Which files and values reach the browser?* Simulate a clean Vercel install without an existing backend dependency tree. The `@duel/*` alias imports `wire.ts` and `input.ts` from `backend/src/duel`. Check [Vercel root-directory access](https://vercel.com/docs/builds/configure-a-build#root-directory), Turbopack's parent root, Zod resolution and rebuilds after shared changes. If needed, extract a browser-safe shared package. Keep server modules and secrets out of client bundles.
- [ ] **4. Learn Google Cloud costs and access.** *What keeps costing money when no one plays?* Explain project, billing account, region, zone and permissions. Compare estimated idle and active monthly costs using the [pricing calculator](https://cloud.google.com/products/calculator). Include VM, disk, IP, database, backups, traffic, logs, domain, Vercel and Clerk. Record assumptions, a shutdown checklist and residual charges. After approval, set up an isolated project, least-privilege access and [budget alerts](https://docs.cloud.google.com/billing/docs/how-to/budgets). Alerts do not cap spending.
- [ ] **5. Plan domains, environments and authentication.** *How does the API know who sent a request?* Confirm domain ownership, DNS control and separate development, rehearsal and production credentials. Follow [Clerk production setup](https://clerk.com/docs/guides/development/deployment/production) and [Google sign-in](https://clerk.com/docs/guides/configure/auth-strategies/social-connections/google). Configure custom OAuth credentials, exact callback, Google branding and any required verification. Revisit the “continue to Clerk” question. Test the real chooser before launch.
- [ ] **6. Harden the app locally.** *What happens when a connection fails or a client floods the server?* Validate required production settings at startup. Keep public `/health` lightweight and add a separate readiness check. Review dependencies, request and socket limits, proxy trust, secrets, redacted logs, reconnects and graceful shutdown. Add a way to stop new games and drain active rounds before deployments. Test those behaviors locally.
- [ ] **7. Prepare PostgreSQL.** *How would we recover yesterday's scores?* Use encrypted, restricted connectivity, limited runtime privileges, a separate migration role and bounded connections. Practice on disposable data. Generate Prisma Client during build. Run [Prisma 7 migrate deploy](https://www.prisma.io/docs/orm/v7/prisma-migrate/workflows/development-and-production) once per release from `backend/`, then check migration status. Never use development migrations, reset or a shadow database against production. Restore a backup to an isolated database and measure recovery time.
- [ ] **8. Deploy the backend privately first.** *What actually listens on each port?* Provision only the agreed resources. Use restricted administrative access, a dedicated service identity, managed secrets and OS updates. Build a versioned release, supervise one process and test recovery on restart. Bind Node locally behind the proxy. Verify certificates, WebSocket upgrades, timeouts and firewall rules before opening public web traffic. Keep the app port and database private.
- [ ] **9. Deploy Next.js on Vercel.** *Why might solo work while room joins fail?* Use `frontend/` as the project root and reproduce step 3. Set public API and Clerk values before building. Configure server-only secrets separately. Match the canonical frontend origin exactly in REST, WebSocket and Clerk checks. Verify sign-in, sign-out, onboarding and the room link through redirects. Never allow arbitrary preview domains into production.
- [ ] **10. Rehearse a release and rollback.** *What would we do if a deploy broke ongoing rooms?* Use isolated rehearsal resources, synthetic players and a controlled load. Test monitoring and alerts. Drain games, stop the previous process, apply compatible migrations and start the new version. Practice rolling back both apps with no overlapping backend owners. Document database recovery separately. Check compatibility with already-open browser tabs.
- [ ] **11. Launch to the agreed group.** *How do we know real players can finish a race?* Review readiness, cost, privacy, access controls and rollback together. With approval, promote the verified release, check live traffic and bills, then remove unused rehearsal resources safely. Record live URLs, evidence, limitations and the next review date.

### Environment checklist

| Location | Values to verify |
| --- | --- |
| Vercel browser bundle | `NEXT_PUBLIC_API_URL` as the HTTPS origin, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, sign-in and sign-up paths |
| Vercel server | `CLERK_SECRET_KEY` for the matching instance |
| Google Cloud backend | `NODE_ENV`, `PORT`, `FRONTEND_ORIGIN`, `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `DATABASE_URL` |
| Release job | Temporary access to the intended database with migration permissions |

### Optional system design conversations

Pick one after a related milestone. Ask for a prediction, reproduce the behavior locally, compare measurements, and decide whether to keep or discard the experiment. A learning exercise can be worthwhile even if it never ships. Record larger builds separately.

| Question | Small experiment | Evidence to discuss |
| --- | --- | --- |
| Why do we need a transaction? | Race two joins for the last seat on disposable data. | Which request wins and how many rows exist? |
| How much traffic does each key generate? | Compare two and six simulated racers, then batch only remote progress. | Messages per second, bytes and rival display delay |
| Would a load balancer solve scaling? | Sketch two workers with players split across them. Model one owner per room and a worker crash. | Where do timers live? How can a stale owner be prevented from committing? |
| Would Redis help? | Compare routing messages through pub/sub with storing recoverable state. | What survives missed messages or a restart? |
| When is caching justified? | Measure a profile query before and after a local cache. Finish a round and revoke a friendship. | Latency, stale scores and privacy after revocation |

## Verification

- [ ] Both apps pass lint, typecheck and production build from clean installs. Run the Plan 07 regression suites sequentially on local test data. Never aim fixture cleanup at production.
- [ ] On rehearsal, verify HTTPS, WSS, denied origins, invalid sessions, token renewal, duplicate tabs, disconnects inside and outside grace, restart recovery, drain and rollback. Inspect logs and client assets for secrets, room codes and typed text.
- [ ] Test two independent accounts on separate networks, Google sign-in, guest practice, friends, a duel, a six-player room, repeat rounds, standings and persisted stats. Check 1440px and 390px. Use invited testers only with permission.
- [ ] Agree on measurable thresholds before testing. Record concurrent sockets, 95th-percentile response time, errors, memory and database connections. Demonstrate an alert, backup restoration, cost review and cleanup. Write a short operating guide the learner can follow.
- [ ] Record actual commands, sanitized output, failures and fixes. Update this plan and the index to done only after the approved launch criteria are met.

## Checkpoint for the next chat

- Current step — 2, local Git history. No deployment work has started.
- Fixed choices — Google Cloud backend, Vercel frontend, beginner-friendly dialogue.
- Budget — ₹0 out of pocket, including after credits expire. The learner reports about ₹27,000 in Google Cloud credits. Account type, available credit and expiry remain unverified. No spend authorized or resources created in this session.
- Audience — friends only, all in India. Estimated peak of 100–200 simultaneous players is a future load test target. Capacity is untested.
- Reliability — 1–2 minutes of planned multiplayer downtime is acceptable. An interrupted round may be cancelled and replayed. Preserve saved results and friendships across backend restarts.
- Region candidates — [Mumbai and Delhi](https://docs.cloud.google.com/compute/docs/regions-zones) for a possible credit-funded trial. The [monthly E2-micro allowance](https://docs.cloud.google.com/free/docs/free-cloud-features) only covers eligible VM time in Oregon, Iowa and South Carolina. Region and post-credit hosting remain open.
- Code reviewed — `games.ts` saves start and deadline, `score.ts` tracks edits in memory, and `match.ts` calls `finishGame` for official results. On first authenticated connection after restart, `live.ts` runs recovery and cancels unfinished unscored duels. No restart test performed.
- Git checkpoint — the learner chose guided local commits. Initial `git status --short` showed 20 modified and 12 untracked files including `?? backend/src/duel/lobby.ts`. The multiplayer commit reported `[main 0837f3b] Add private multiplayer rooms, live rounds and standings` and `31 files changed, 1629 insertions(+), 178 deletions(-)`. A Windows line ending in the staged plan index was corrected and `git diff --cached --check` passed (exit 0).
- `git ls-files` listed both npm lockfiles, two migration SQL files and migration_lock.toml. `git check-ignore -v` matched both local .env files. `git remote` returned no names. No publication authorized.
- Next — compare the working folder with a local clone and discuss what Git leaves out. Keep step 2 open for clean builds and agreement on private source and release workflow. Defer billing verification and final region selection to the cost review.

## Result

Step 1 completed through discussion and source inspection. In `backend/src/duel/rooms.ts`, a join goes through `Lobby.admit` and the lobby queue. In `backend/src/rooms.ts`, `joinRoom` locks the player and the room inside a transaction, reads the roster and calls `joinLockedRoom` to claim a seat. The last-seat test in `backend/test/rooms.test.ts` was inspected but not run. No cloud changes.

## What We Learned

The learner explained why saved results and friendships survive a backend restart, why a single race owner should judge the finish, and why different players joining different rooms do not contend for the same room row. Revisit two or three servers, Redis and coordination as a later learning exercise.
