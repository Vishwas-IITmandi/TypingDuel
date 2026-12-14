import { SignUp } from "@clerk/nextjs";
import { Suspense } from "react";
import { AccountFrame } from "@/account/frame";

export default function SignUpPage() {
  return (
    <AccountFrame>
      <Suspense fallback={<p role="status">Loading account…</p>}>
        <SignUp />
      </Suspense>
    </AccountFrame>
  );
}
