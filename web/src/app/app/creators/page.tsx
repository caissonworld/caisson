import type { Metadata } from "next";
import { Creators } from "@/components/app/pages/Account";

export const metadata: Metadata = { title: "Creator hub" };

export default function Page() {
  return <Creators />;
}
