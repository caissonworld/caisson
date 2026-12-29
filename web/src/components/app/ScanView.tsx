"use client";
import { useT } from "@/lib/app/i18n";
import type { ScanResult, ScanStatus } from "@/lib/app/types";
import { Ic } from "./icons";

const ICON: Record<ScanStatus, string> = { pass: "check", warn: "eye", unknown: "minus", info: "info" };
const GROUPS = ["contract", "liquidity", "holders", "activity", "names"] as const;

export function useScanLabels() {
  const t = useT();
  return {
    status: { pass: t("Pass"), warn: t("Check this"), unknown: t("Unknown"), info: t("Info") } as Record<ScanStatus, string>,
    group: { contract: t("Contract"), liquidity: t("Liquidity"), holders: t("Holders"), activity: t("Activity"), names: t("Name") } as Record<(typeof GROUPS)[number], string>,
  };
}

/** The list of checks, grouped. Neutral words only: found = "Check this", not found = "Unknown". */
export function ScanChecks({ r, groups = true }: { r: ScanResult; groups?: boolean }) {
  const t = useT();
  const L = useScanLabels();
  return (
    <div>
      {GROUPS.map((g) => {
        const rows = r.checks.filter((c) => c.group === g);
        if (rows.length === 0) return null;
        return (
          <section key={g}>
            {groups ? <h3 className="a-eyebrow" style={{ padding: "14px 0 2px" }}>{L.group[g]}</h3> : null}
            {rows.map((c) => (
              <div key={c.id} className="a-check" data-s={c.status}>
                <span className="a-check-ic"><Ic n={ICON[c.status]} /></span>
                <b>
                  {t(c.title)}
                  <span className="a-pill" data-tone={c.status === "pass" ? "up" : c.status === "warn" ? "warn" : undefined}>{L.status[c.status]}</span>
                </b>
                <p>{c.detail}</p>
              </div>
            ))}
          </section>
        );
      })}
    </div>
  );
}
