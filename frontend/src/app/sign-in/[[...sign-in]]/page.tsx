import { SignIn } from "@clerk/nextjs";
import { Suspense } from "react";
import { AccountFrame } from "@/account/frame";

export default function SignInPage() {
  return (
    <AccountFrame>
      <Suspense fallback={<p role="status">Loading account…</p>}>
        <SignIn />
      </Suspense>
    </AccountFrame>
  );
}
