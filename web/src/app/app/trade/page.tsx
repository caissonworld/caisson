import type { Metadata } from "next";
import { Markets } from "@/components/app/pages/Markets";

export const metadata: Metadata = { title: "Trade" };

export default function Page() {
  return <Markets />;
}
