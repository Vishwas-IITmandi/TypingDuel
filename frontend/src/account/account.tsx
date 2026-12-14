"use client";

import { useSession, useClerk } from "@clerk/nextjs";
import { LogIn, LogOut, RefreshCw, UserPlus, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { IconButton } from "@/components/ui/controls";
import { Menu } from "@/components/ui/menu";
import { playerRequest, type Player } from "./player";

type Session = NonNullable<ReturnType<typeof useSession>["session"]>;
type State = { status: "loading" | "error" } | { status: "ready"; player: Player | null };

function Lookup({ session, children }: {
  session: Session;
  children: (state: State) => ReactNode;
}) {
  const [state, setState] = useState<State>({ status: "loading" });
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const result = await playerRequest(await session.getToken(), signal);
        if (!signal.aborted) setState("player" in result
          ? { status: "ready", player: result.player } : { status: "error" });
      } catch {
        if (!signal.aborted) setState({ status: "error" });
      }
    }
    void load();
    return () => controller.abort();
  }, [session]);
  return children(state);
}

export function CurrentPlayer({ children, fallback }: {
  children: (state: State, session: Session, retry: () => void) => ReactNode;
  fallback: ReactNode;
}) {
  const { isLoaded, session } = useSession();
  const [attempt, setAttempt] = useState(0);
  if (!isLoaded) return <span role="status" aria-label="Loading account" />;
  if (!session) return fallback;
  return (
    <Lookup key={session.id + ":" + attempt} session={session}>
      {state => children(state, session, () => setAttempt(value => value + 1))}
    </Lookup>
  );
}

export function Account() {
  const router = useRouter();
  const { signOut } = useClerk();
  return (
    <CurrentPlayer fallback={
      <Menu label="Account" icon={UserRound}
        items={[{ label: "Sign in", icon: LogIn }, { label: "Sign up", icon: UserPlus }]}
        onSelect={action => router.push(action === "Sign in" ? "/sign-in" : "/sign-up")} />
    }>
      {(state, _session, retry) => {
        if (state.status === "loading") return <IconButton icon={UserRound} label="Loading account" disabled />;
        const player = state.status === "ready" ? state.player : null;
        const caption = player ? "@" + player.tag : state.status === "error" ? "Account unavailable" : undefined;
        const items = state.status === "error" ? [{ label: "Retry", icon: RefreshCw }]
          : player ? [{ label: "Profile", icon: UserRound }] : [{ label: "Finish setup", icon: UserPlus }];
        return <Menu label={caption ?? "Account"} icon={UserRound} caption={caption}
          items={[...items, { label: "Sign out", icon: LogOut }]}
          onSelect={action => {
            if (action === "Retry") retry();
            else if (action === "Profile") router.push("/profile");
            else if (action === "Finish setup") router.push("/onboarding");
            else void signOut({ redirectUrl: "/" });
          }} />;
      }}
    </CurrentPlayer>
  );
}
