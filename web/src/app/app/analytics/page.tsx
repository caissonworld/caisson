import type { Metadata } from "next";
import { Analytics } from "@/components/app/pages/Info";

export const metadata: Metadata = { title: "Analytics" };

export default function Page() {
  return <Analytics />;
}
