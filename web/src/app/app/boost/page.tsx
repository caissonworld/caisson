import type { Metadata } from "next";
import { BoostPage } from "@/components/app/pages/Info";

export const metadata: Metadata = { title: "Boost" };

export default function Page() {
  return <BoostPage />;
}
