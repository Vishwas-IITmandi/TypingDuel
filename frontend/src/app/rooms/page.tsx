import { auth } from "@clerk/nextjs/server";
import { Suspense } from "react";
import { Rooms, SignInForRoom } from "@/rooms/rooms";

async function Protected() {
  // Fragments never reach the server. Let the guest save the code in this
  // tab before redirecting to Clerk. Only signed-in users get the room UI.
  const { userId } = await auth();
  return userId ? <Rooms /> : <SignInForRoom />;
}

export default function RoomsPage() {
  return <Suspense fallback={<main role="status">Checking account…</main>}><Protected /></Suspense>;
}
