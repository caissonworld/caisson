import type { Metadata } from "next";
import { Suspense } from "react";
import { Scan } from "@/components/app/pages/Scan";

export const metadata: Metadata = { title: "Scan" };

export default function Page() {
  // useSearchParams needs a Suspense boundary
  return (
    <Suspense>
      <Scan />
    </Suspense>
  );
}
