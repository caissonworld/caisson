import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TokenPage } from "@/components/app/pages/TokenPage";

export const metadata: Metadata = { title: "Trade" };

export default async function Page({ params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) notFound();
  return <TokenPage key={address.toLowerCase()} address={address.toLowerCase() as `0x${string}`} />;
}
