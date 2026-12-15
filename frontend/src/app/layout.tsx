import { ClerkProvider } from "@clerk/nextjs";
import { DuelProvider } from "@/duel/provider";
import { Notification } from "@/duel/challenge";
import { Suspense } from "react";
import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "TypingDuel",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <ClerkProvider
          signInUrl="/sign-in"
          signUpUrl="/sign-up"
          signInForceRedirectUrl="/onboarding"
          signUpForceRedirectUrl="/onboarding"
          localization={{ signIn: { start: { title: "Sign in to TypingDuel", titleCombined: "Sign in to TypingDuel" } } }}
          appearance={{ variables: {
            colorBackground: "var(--surface)",
            colorForeground: "var(--ink)",
            colorPrimary: "var(--account-accent)",
            colorPrimaryForeground: "var(--surface)",
            colorMutedForeground: "var(--label)",
            colorInput: "var(--canvas)",
            colorInputForeground: "var(--ink)",
            colorDanger: "var(--account-error)",
            fontFamily: "var(--body-face)",
            borderRadius: "var(--radius)",
          } }}
        >
          <DuelProvider>
            {children}
            <Suspense fallback={null}><Notification /></Suspense>
          </DuelProvider>
        </ClerkProvider>
      </body>
    </html>
  );
}
