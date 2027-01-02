import type { Metadata } from "next";
import { AffiliatePage } from "@/components/app/pages/Affiliate";

export const metadata: Metadata = { title: "Affiliate" };

export default function Page() {
  return <AffiliatePage />;
}
