import { SocialPage } from "@/social/page";

export const metadata = { title: "Player profile · MonkeyDuel" };

export default function Player({ params }: { params: Promise<{ tag: string }> }) {
  return <SocialPage params={params} />;
}
