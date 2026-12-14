# MonkeyDuel

MonkeyDuel is a competitive typing platform for solo practice on the home page,
1v1 friend duels, and multiplayer rooms. Planned modes use time (15/30/60 seconds)
or word count (10/25/50). The scaffold contains no gameplay yet.

## Docs first

Never assume package versions. Before coding, check the relevant package.json,
package-lock.json, and installed docs. For Next.js start in
`frontend/node_modules/next/dist/docs/`. For database changes check the matching
Prisma ORM documentation and relevant Prisma skills. Check project skills in `skills/`.

## Commands

Use Node.js 24 and npm. Each directory has its own lockfile. Run `npm ci` in each
on a fresh checkout. Copy each `.env.example` to `.env` for local configuration.
Keep credentials out of Git. The empty page and health check need no database.

| Task | From `frontend/` | From `backend/` |
| --- | --- | --- |
| Development | `npm run dev` | `npm run dev` |
| Lint | `npm run lint` | `npm run lint` |
| Type check | `npm run typecheck` | `npm run typecheck` |
| Build | `npm run build` | `npm run build` |
| Run built app | `npm start` | `npm start` |

Run Prisma commands from `backend/`. Set `DATABASE_URL` to a development
PostgreSQL database before running migration commands.

- Create and apply a migration with `npx prisma migrate dev --name change_name`.
  Replace `change_name` with a descriptive name.
- Check migrations with `npx prisma migrate status`.
- Validate the schema with `npx prisma validate`.
- Regenerate the client after schema changes with `npx prisma generate`.
  Installation also generates the client. Never edit generated files.

## Architecture and ownership

- Frontend owns the local typing engine, UI primitives in
  `frontend/src/components/ui/`, tokens in `frontend/src/app/globals.css`,
  and the WebSocket client. The `@/*` alias resolves to `frontend/src/*`.
- Backend owns REST APIs, the WebSocket room and duel server, authoritative match
  state, deterministic word seeds, and PostgreSQL access through Prisma.
  Reuse the singleton in `backend/src/db.ts`.

## Brand and UI

Keep the UI minimalist, distraction-free, and keyboard-first, inspired by Monkeytype.
Once defined, the tokens in `frontend/src/app/globals.css` are the single source of
truth for visual values. Never hardcode colors, fonts, or radii elsewhere.

## Design invariants

1. Render keystrokes locally and immediately. Never wait for a network round trip.
2. The server owns the word list, countdown, official timer, final WPM, and accuracy.
3. Use deterministic seeds so every player in a match gets the same word sequence.
4. Validate data with Zod at every REST and WebSocket boundary.
5. Enforce `waiting` → `countdown` → `active` → `finished` in order.
6. Use design tokens for all visual values. No raw styles outside the tokens.

## Building from designs

Read reference screenshots in `frontend/prompt-assets/`. Map every visual value to
a CSS token in `globals.css` before building components. Check both desktop (1440px)
and mobile (390px) layouts against the references.

## How we build features

For **“plan with me”** sessions, write no code. Ask one or two questions per turn
and recommend a default for each.

For a standard feature, follow these steps.

1. Understand the request, inspect the affected code, and identify constraints.
2. Copy `prompts/TEMPLATE.md` to `prompts/NN-feature-name.md`. Fill in the plan,
   set status to `review`, and add or update its row in `prompts/README.md`.
3. Stop for approval. Give a five-line summary covering goal, scope, decisions,
   invariants, and verification. Offer exactly these choices.
   - Approve and build now
   - Approve for fresh session
   - Change something
4. For a fresh session, record approval and stop. For changes, revise and seek
   approval again. Once approved for implementation, build one step at a time
   and check off each completed step.
5. Run verification and record actual command output. Report failures clearly.
6. Fill in `## Result` and `## What We Learned`. Mark the plan and index `done`
   and propose one-line updates to `AGENTS.md` for durable lessons.

## Reporting format

End every code change with these sections, in order.

- **Done** — summarize what changed and any assumptions.
- **Verified** — show ✅ or ❌ for each check with the command and real output.
  Include the exit code for silent checks and disclose anything untested.
- **Invariants touched** — name the relevant rules and how they were preserved.
- **Test it yourself** — give reproducible steps. End with `Expected: ...`.
