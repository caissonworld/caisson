import type { Metadata } from "next";
import { Docs } from "@/components/app/pages/Docs";

export const metadata: Metadata = { title: "How it works" };

export default function Page() {
  return <Docs />;
}
