import type { Metadata } from "next";
import { CreatorCenter } from "@/components/app/pages/CreatorCenter";

export const metadata: Metadata = { title: "Creator Center" };

export default function Page() {
  return <CreatorCenter />;
}
