import { auth } from "@clerk/nextjs/server";
import { Suspense } from "react";
import { AccountFrame } from "@/account/frame";
import { Onboarding } from "@/account/onboarding";

async function Setup() {
  await auth.protect();
  return <Onboarding />;
}

export default function OnboardingPage() {
  return (
    <AccountFrame>
      <Suspense fallback={<p role="status">Checking account…</p>}>
        <Setup />
      </Suspense>
    </AccountFrame>
  );
}
