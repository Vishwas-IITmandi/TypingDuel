import "dotenv/config";
import { clerkMiddleware, getAuth, type ClerkMiddlewareOptions } from "@clerk/express";
import cors from "cors";
import express, { type ErrorRequestHandler, type Response } from "express";
import { z } from "zod";
import { claimInput, claimPlayer, playerFor, playerResponse } from "./players.js";
import { applyChange, change, friendsOf, readProfile, success, username, viewerFor } from "./community.js";
import { recordSolo, soloInput } from "./solo.js";

const failure = z.strictObject({
  error: z.enum(["unauthorized", "forbidden", "invalid_input", "username_taken",
    "already_onboarded", "unavailable", "not_found", "setup_required", "conflict"]),
});

function fail(res: Response, status: number, error: z.infer<typeof failure>["error"]) {
  res.status(status).json(failure.parse({ error }));
}

const empty = z.strictObject({});
const bearer = z.string().regex(/^Bearer [^\s]+$/i);

export function createApp(options: ClerkMiddlewareOptions = {}, invitationsChanged?: () => void) {
  const app = express();
  const origin = process.env.FRONTEND_ORIGIN || "http://localhost:3000";
  app.get("/health", (_req, res) => {
    res.json(z.strictObject({ status: z.literal("ok") }).parse({ status: "ok" }));
  });

  const api = express.Router();
  app.use("/api", api);
  api.use((req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    if (req.headers.origin && req.headers.origin !== origin) return fail(res, 403, "forbidden");
    next();
  });
  api.use(cors({ origin, methods: ["GET", "POST"], allowedHeaders: ["Authorization", "Content-Type"] }));
  api.use((req, res, next) => {
    if (!bearer.safeParse(req.headers.authorization).success) return fail(res, 401, "unauthorized");
    next();
  });
  api.use(clerkMiddleware({ ...options, authorizedParties: [origin] }));
  api.use((req, res, next) => {
    const session = getAuth(req, { acceptsToken: "session_token" });
    if (!session.isAuthenticated || !session.userId) return fail(res, 401, "unauthorized");
    if (!empty.safeParse(req.query).success) return fail(res, 400, "invalid_input");
    res.locals.clerkUserId = session.userId;
    next();
  });

  api.get("/me", async (_req, res) => {
    const player = await playerFor(res.locals.clerkUserId);
    res.json(playerResponse.parse({ player }));
  });
  api.post("/onboarding", express.json({ limit: "2kb" }), async (req, res) => {
    const input = claimInput.safeParse(req.body);
    if (!input.success) return fail(res, 400, "invalid_input");
    const result = await claimPlayer(res.locals.clerkUserId, input.data.username);
    if (result.status === 409) return fail(res, 409, result.body.error);
    res.status(result.status).json(playerResponse.parse(result.body));
  });
  api.use(["/friends", "/profile", "/solo"], async (_req, res, next) => {
    const viewer = await viewerFor(res.locals.clerkUserId);
    if (!viewer) return fail(res, 403, "setup_required");
    res.locals.viewer = viewer;
    next();
  });
  api.post("/solo", express.json({ limit: "2kb" }), async (req, res) => {
    const input = soloInput.safeParse(req.body);
    if (!input.success) return fail(res, 400, "invalid_input");
    if (!await recordSolo(res.locals.viewer.id, input.data)) return fail(res, 409, "conflict");
    res.json(success.parse({ ok: true }));
  });
  api.get("/friends", async (_req, res) => {
    res.json(await friendsOf(res.locals.viewer.id));
  });
  api.post("/friends", express.json({ limit: "2kb" }), async (req, res) => {
    const input = change.safeParse(req.body);
    if (!input.success) return fail(res, 400, "invalid_input");
    const result = await applyChange(res.locals.viewer.id, input.data);
    if (result === "not_found") return fail(res, 404, result);
    if (result === "invalid_input") return fail(res, 400, result);
    if (result === "conflict") return fail(res, 409, result);
    if (input.data.action === "block" || input.data.action === "unfriend") invitationsChanged?.();
    res.json(success.parse({ ok: true }));
  });
  api.get("/profile{/:tag}", async (req, res) => {
    const input = username.optional().safeParse(req.params.tag);
    if (!input.success) return fail(res, 400, "invalid_input");
    const result = await readProfile(res.locals.viewer, input.data);
    if (!result) return fail(res, 404, "not_found");
    res.json(result);
  });
  api.use((_req, res) => fail(res, 404, "not_found"));
  const handleError: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.status >= 400 && error.status < 500) return fail(res, 400, "invalid_input");
    console.error("Player API request failed", error.name);
    fail(res, 503, "unavailable");
  };
  api.use(handleError);
  return app;
}
