# 04 — Clerk authentication and player onboarding

**Status** done

Approved and implemented on 2026-12-15.

## Scope

- Add Clerk sign-up, sign-in and sign-out, link verified accounts to players, and let each player claim a unique public @username. Keep guest practice available.
- Defer renaming, profile editing, custom avatars, account deletion sync, friends UI, score uploads, multiplayer and production deployment.

## Goal

Guests can start typing immediately. After signing in for the first time, a player chooses a handle and returns to practice with their @username in the account menu. If they leave early, they can resume setup. Returning players skip the form.

## Design & Decisions

### Player identity

- Follow [plan 03](03-core-schema.md). Clerk handles authentication. MonkeyDuel owns the public tag. Keep the permanent player UUID for all existing relations.
- Add a nullable unique `User.clerkUserId` in a new migration. This preserves existing rows and synthetic fixtures. New onboarded players always have a verified Clerk ID. Never associate an existing row by matching a tag or email.
- Create the player only on a successful claim. No placeholder tags, webhook dependency or duplicate onboarding flag. Derive completion from the linked row. Do not copy email, legal name or credentials into player data.
- Proposed default for new handles is 3–20 ASCII letters, digits or underscores. Trim outer whitespace, allow one leading @, validate the remaining characters and reuse `normalizeTag` from `backend/src/social.ts`. Store lowercase without @ and show the canonical preview before submission. Initialize the non-unique display name from the tag and leave the avatar unset. Keep existing tag lookup and database checks compatible with older rows.

### Account flow

- Use one Clerk development application across both apps. No Clerk dependency was found in either manifest. Recheck project linkage before setup, preserve any existing configuration and use the Clerk CLI with `--no-skills` for a new setup. Clerk skills are already available. Keep credentials and local Clerk state out of Git. Document variable names in the examples and expose only the publishable key and public API origin to the browser.
- Use [Clerk for Next.js](https://clerk.com/docs/nextjs/getting-started/quickstart) with `src/proxy.ts`, a provider inside the body and prebuilt sign-in and sign-up pages. Next.js 16.5.1 has Cache Components enabled. Keep request-dependent rendering and Clerk catch-all pages inside Suspense. Protect `/onboarding` on the server and leave practice and health public.
- Replace the disabled Profile control in `Solo` with a keyboard-accessible account entry. Send sign-in and sign-up completions to `/onboarding`. Check the current player there and return existing players to `/`. Show “Finish setup” on the home page for signed-in players without a tag. Allow sign-out throughout. Never redirect away from an active test when a lookup resolves.
- Use a labeled username field, visible @ prefix, inline rules and errors, Enter to submit, pending feedback and retry. Keep entered text on conflict. Reuse the existing shell, controls and tokens. Preserve the compact mobile header and hide account controls during focused typing. The four reference screenshots cover the shell, focus and settings. There is no dedicated auth mockup.

### API and concurrency

- Send the [Clerk session token](https://clerk.com/docs/guides/development/making-requests) as a bearer token to Express. Use [Clerk Express middleware](https://clerk.com/docs/expressjs/getting-started/quickstart) to verify user sessions, check authorized parties and restrict CORS to the configured frontend origin. Return JSON 401 for missing or invalid sessions. Derive identity solely from the verified session.
- `GET /api/me` returns the current player's tag, display name and avatar reference or an explicit null player for incomplete setup. Keep responses private and uncached. Separate loading, signed-out, incomplete and unavailable states. Discard stale responses on account switches.
- `POST /api/onboarding` accepts only `{ username }`. Return 400 for malformed or invalid input. Use the Prisma singleton and let the unique indexes decide simultaneous claims. Return 201 on creation. On a [unique conflict](https://www.prisma.io/docs/orm/v7/reference/error-reference#p2002), re-read by verified Clerk ID. Return 200 for the same claim, 409 for an already linked account attempting a different tag, or 409 for a taken tag. Never overwrite another player. Handle unrelated failures separately without leaking internals.
- Check availability on submit. An earlier availability check could become stale before the insert.

## Invariants Touched

- **1** Keep typing local. Account requests stay outside the engine and must never steal focus or reset a run.
- **4** Use strict Zod schemas at the new REST boundaries, including response parsing in the frontend. Never accept client-supplied identity.
- **6** Map any new visual values to `globals.css` tokens before building UI, including Clerk appearance settings.
- **2, 3, 5** No changes to match authority, seeds or phase transitions.

## Steps

- [x] Configure one development instance and compatible Clerk SDKs, frontend Zod, lockfiles, ignored local state and example configuration.
- [x] Add the unique Clerk link, review and apply the additive migration on development PostgreSQL and regenerate Prisma Client.
- [x] Implement verified session handling, player lookup and atomic claims with API and database tests.
- [x] Connect the account control, auth pages, onboarding form, returning-player flow and sign-out.
- [x] Run the checks below, record actual output and update the plan and index.

## Verification

- [x] Both apps on Node 24 — `npm run lint`, `npm run typecheck`, `npm run build`. Frontend — `npm test` and `npx -y clerk@latest doctor`. Start both apps and verify public health.
- [x] Backend — `npx prisma validate`, `npx prisma migrate dev --name link_clerk_user --create-only`, review SQL, `npx prisma migrate dev`, `npx prisma generate`, `npx prisma migrate status` and `npm run test:db`. Run and record API tests too.
- [x] Test absent, expired and invalid tokens, disallowed origins, forged IDs, invalid handles, length limits, duplicate submissions and case variants. Race two accounts for one handle and one account for two handles. Assert one winner, no reassignment and no exposed private data.
- [x] Exercise guest practice, sign-up, interrupted setup, conflict recovery, reload, returning sign-in, sign-out, identity isolation across API sessions and API failure. Verify guest typing stays responsive and input in auth fields never starts a run.
- [x] Compare 1440px and 390px layouts against `frontend/prompt-assets/`. Check keyboard navigation, focus visibility, mobile overflow and the longest allowed handle.

## Result

Clerk handles sign-up and sign-in. Guests retain solo practice. First-time players claim their tag on a separate keyboard-accessible page, with a resume option in the account menu. Returning players go back to practice. The API exposes only the authenticated player's profile fields. Only the successful claim creates a player.

Both apps use the same development instance, named `frontend` by the Clerk CLI. Development keys live in ignored local configuration. No production instance was configured. One approved synthetic Clerk user and its player `@test_md_uoqsmu1nsn00` remain available for repeat browser checks.

### Evidence from 2026-12-15

Node 24.11.1, npm 11.6.2, Next.js 16.5.1, Clerk Next.js 7.15.0, Clerk Express 2.1.109 and Prisma 7.10.1. Final commands exited 0.

| Location | Command | Observed output |
| --- | --- | --- |
| Both | `npm run lint` | `eslint .`, exit 0 in each |
| Both | `npm run typecheck` | `tsc --noEmit`, exit 0 in each |
| Backend | `npm run build` | `tsc`, exit 0 |
| Frontend | `npm run build` | `Compiled successfully in 1776ms`, `Generating static pages using 9 workers (8/8) in 700ms` |
| Backend | `npx prisma validate` | `The schema at prisma\\schema.prisma is valid 🚀` |
| Backend | `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script --output prisma/migrations/20261214210012_link_clerk_user/migration.sql` | Reviewed a nullable TEXT column and unique index on `User.clerkUserId` |
| Backend | `npx prisma migrate dev` | `Applying migration` `20261214210012_link_clerk_user`, `Your database is now in sync with your schema.` |
| Backend | `npx prisma generate` | `Generated Prisma Client (7.10.1)` |
| Backend | `npx prisma migrate status` | `2 migrations found in prisma/migrations`, `Database schema is up to date!` |
| Backend | `npm run test:db` | `tests 17`, `pass 17`, `fail 0`, `skipped 0` |
| Frontend | `npm test` | `tests 7`, `pass 7`, `fail 0`. Existing Node module-type warning for the solo engine. |
| Both | `npx -y clerk@latest doctor --json` | `Project linked pass`, `Application reachable pass`, `Environment variables pass`, `Instance IDs warn` for optional production setup |
| Both | `npm run dev` | `Ready in 2.5s`, `MonkeyDuel API listening on port 4000` |
| Root | `Invoke-RestMethod http://localhost:4000/health` | `{"status":"ok"}` |
| Frontend | `npm run test:auth` | `Clerk, practice and player onboarding`, `pass 1`, `fail 0`, `skipped 0` |

The CLI completed scaffolding but stalled before exit. Stopped that process, used `clerk env pull --file .env --instance dev` in each app and confirmed both with doctor. Prisma's `migrate dev --name link_clerk_user --create-only` exited 1 with `Prisma Migrate has detected that the environment is non-interactive`. The diff command above generated the SQL for review before application. The first API test run returned 401 for synthetic sessions until the signed fixture included Clerk's session category. All cases then passed with the real Express middleware.

Chrome at 1440×900 and 390×844 showed the existing desktop and compact headers, focus mode and readable forms. Checked keyboard navigation, Escape focus restoration, typing isolation and a 20-character handle. Fixed a low-contrast Clerk button by mapping the accent to a dedicated appearance token. A separate live browser run used email verification, exited and resumed setup, then received `201 /api/onboarding` and `200 /api/me`. The reusable browser test exercises real Clerk sign-in via its test helper and simulates a network error, incomplete player and 409 conflict. Concurrent database tests exercised actual conflicts and isolated four synthetic identities. Switching between two live Clerk accounts and Google sign-in were not tested.

### Repeat the browser test

Start both local servers on ports 3000 and 4000. From `frontend/` with Chrome installed, use a previously onboarded development test address in PowerShell.

```powershell
$env:CLERK_TEST_EMAIL = 'monkeyduel04_68sy3ycp+clerk_test@example.com'
npm run test:auth
```

## What We Learned

The database can enforce both ownership and uniqueness in one insert. A retry after a lost response is safe when the verified account already owns that exact tag. A different tag from the same account must leave the original row unchanged.

Proposed AGENTS.md addition — For player APIs, derive identity from the verified Clerk session and resolve the permanent player UUID on the backend.
