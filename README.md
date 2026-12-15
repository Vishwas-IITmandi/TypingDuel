# TypingDuel

TypingDuel supports solo typing practice, friend duels and private multiplayer rooms.
The Next.js frontend lives in `frontend/`. The Node.js API and WebSocket server
live in `backend/`.

## Resume development after a restart

Use two Windows PowerShell terminals starting in the project root. This assumes
the existing Node.js 24 setup, installed packages and local development .env files.
Docker Desktop is optional for this workflow.

**Terminal 1 — local Prisma Postgres and API**

```powershell
Set-Location backend
npx prisma dev ls
# Only if monkeyduel-core is stopped
npx prisma dev start monkeyduel-core
npm run dev
```

If the named instance is missing, check which Windows user and machine you are
using before creating a different database. Keep the output of `prisma dev ls`
private because it can include connection details.

**Terminal 2 — frontend**

```powershell
Set-Location frontend
npm run dev
```

Open [TypingDuel](http://localhost:3000) and check [API health](http://localhost:4000/health).
Sign in and load your profile to check the database path. Stop both dev servers
with Ctrl+C. To stop the database as well, run `npx prisma dev stop monkeyduel-core`
from `backend/`. Keep hosted credentials out of this setup.

## Run the API locally with Docker

Start Docker Desktop in Linux container mode. In Windows PowerShell, run these
commands from the repository root.

```powershell
docker build -t monkeyduel-api:local ./backend
docker run --rm -d --name monkeyduel-check --read-only --cap-drop ALL -p 127.0.0.1:4400:4000 monkeyduel-api:local
```

Docker forwards port 4400 on your computer to port 4000 in the container.
Only your computer can use this binding. Once the API starts, check it and stop it.

```powershell
docker logs monkeyduel-check
Invoke-RestMethod http://127.0.0.1:4400/health
docker stop monkeyduel-check
```

The health response should contain `{"status":"ok"}`. If port 4400 is busy,
change the host port in both the run command and URL. Stopping this container
removes it. To remove the local image too, run `docker image rm monkeyduel-api:local`.

### What this checks

The image builds with Node.js 24 and the backend lockfile. During `npm ci`,
Prisma reads the schema and TypeScript configuration to generate a client.
TypeScript compiles the server and client together. Docker copies the compiled
output and runtime dependencies into an image that runs as the `node` user.

The health check needs no secrets or database. It confirms the HTTP server
responds. It does not test Clerk, PostgreSQL or multiplayer. Anonymous requests
to `/api/me` should return HTTP 401.

The image contains the API and the Prisma client library. PostgreSQL runs
separately. Starting the example on port 4400 leaves the development frontend
pointing at port 4000. If you choose Docker for development, stop the native
backend first, match the frontend's API port and supply development settings
at runtime. A local database must be reachable from inside the container.

### Running with real data

The image excludes local environment files and runs no migrations. Supply runtime
configuration separately using the names in [backend/.env.example](backend/.env.example).
Inside a container, `localhost` refers to that container.

**Run one live backend per game database.** On the first authenticated connection,
recovery can discard unfinished rounds. Stop any existing backend using that
database before connecting a new instance. Keep development and production separate.
