import { auth } from "@clerk/nextjs/server";
import { Suspense } from "react";
import { Community } from "./community";

type Props = { friends?: boolean; params?: Promise<{ tag: string }> };

async function Protected({ friends, params }: Props) {
  await auth.protect();
  return <Community friends={friends} tag={(await params)?.tag} />;
}

export function SocialPage(props: Props) {
  return (
    <Suspense fallback={<main role="status">Checking account…</main>}>
      <Protected {...props} />
    </Suspense>
  );
}
