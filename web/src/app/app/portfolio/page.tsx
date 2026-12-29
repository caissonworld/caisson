import type { Metadata } from "next";
import { Portfolio } from "@/components/app/pages/Account";

export const metadata: Metadata = { title: "Portfolio" };

export default function Page() {
  return <Portfolio />;
}
