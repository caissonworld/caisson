import type { Metadata } from "next";
import { TermsPage } from "@/components/app/pages/Info";

export const metadata: Metadata = { title: "Terms" };

export default function Page() {
  return <TermsPage />;
}
