import type { Metadata } from "next";
import { Leaderboard } from "@/components/app/pages/Info";

export const metadata: Metadata = { title: "Leaderboard" };

export default function Page() {
  return <Leaderboard />;
}
