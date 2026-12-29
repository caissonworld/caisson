import type { Metadata } from "next";
import { Launch } from "@/components/app/pages/Launch";

export const metadata: Metadata = { title: "Launch" };

export default function Page() {
  return <Launch />;
}
