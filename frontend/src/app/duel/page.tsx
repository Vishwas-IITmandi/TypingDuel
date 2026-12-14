import { auth } from "@clerk/nextjs/server";
import { Suspense } from "react";
import { Duel } from "@/duel/duel";

async function Protected() {
  await auth.protect();
  return <Duel />;
}

export default function DuelPage() {
  return <Suspense fallback={<main role="status">Checking account…</main>}><Protected /></Suspense>;
}
