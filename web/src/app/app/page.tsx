import type { Metadata } from "next";
import { Board } from "@/components/app/pages/Board";

export const metadata: Metadata = { title: "Board" };

export default function Page() {
  return <Board />;
}
