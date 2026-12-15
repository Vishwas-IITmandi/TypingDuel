"use client";

import { useSession } from "@clerk/nextjs";
import { DoorOpen, Keyboard, Swords, UserRound, UsersRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Account } from "@/account/account";
import { username } from "@/account/player";
import { IconButton } from "@/components/ui/controls";
import { Shell } from "@/components/ui/shell";
import { Friends } from "./friends";
import { PlayerProfile } from "./profile";
import styles from "./social.module.css";

export function Community({ friends, tag }: { friends?: boolean; tag?: string }) {
  const router = useRouter();
  const { session, isLoaded } = useSession();
  const target = username.optional().safeParse(tag);
  return (
    <Shell page focused={false} highContrast={false}
      navigation={<>
        <IconButton icon={Keyboard} label="Back to practice" onClick={() => router.push("/")} />
        <IconButton icon={Swords} label="Duel" onClick={() => router.push("/duel")} />
        <IconButton icon={DoorOpen} label="Rooms" onClick={() => router.push("/rooms")} />
      </>}
      account={<Account />}
      controls={
        <nav aria-label="Players" className={styles.nav}>
          <Link href="/friends" aria-current={friends ? "page" : undefined}><UsersRound />friends</Link>
          <Link href="/profile" aria-current={!friends && !tag ? "page" : undefined}><UserRound />my profile</Link>
        </nav>
      }
      footer={<Link className={styles.back} href="/">Back to practice</Link>}>
      <div className={styles.page} key={session?.id}>
        {!isLoaded ? <p role="status">Loading…</p> : !session ? <Link href="/sign-in">Sign in</Link>
          : friends ? <Friends session={session} />
          : target.success ? <PlayerProfile key={target.data} session={session} tag={target.data} />
          : <p>Invalid username. <Link href="/friends">Find a player</Link></p>}
      </div>
    </Shell>
  );
}
