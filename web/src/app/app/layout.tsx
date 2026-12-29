import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Shell } from "@/components/app/Shell";
import { getDeployment } from "@/lib/app/server";
import "./app.css";

export const metadata: Metadata = {
  title: { default: "CAISSON app", template: "%s · CAISSON" },
  description: "Launch, check and trade coins on X Layer.",
};
export const viewport: Viewport = { themeColor: "#ffffff" };
// the deployment file is read per request (it changes when the contracts are redeployed)
export const dynamic = "force-dynamic";

export default function AppLayout({ children }: { children: ReactNode }) {
  const d = getDeployment();
  if (!d) {
    return (
      <div className="ap" style={{ placeItems: "center", display: "grid", padding: 24 }}>
        <div className="a-empty">
          <b>CAISSON is not available right now.</b>
          <span>Please try again in a moment.</span>
        </div>
      </div>
    );
  }
  return <Shell d={d}>{children}</Shell>;
}
