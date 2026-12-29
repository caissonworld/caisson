import type { Metadata } from "next";
import { Explore } from "@/components/app/pages/Explore";

export const metadata: Metadata = { title: "Explore" };

export default function Page() {
  return <Explore />;
}
