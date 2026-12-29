import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CoinPage } from "@/components/app/pages/CoinPage";

export const metadata: Metadata = { title: "Coin" };

export default async function Page({ params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) notFound();
  return <CoinPage address={address.toLowerCase() as `0x${string}`} />;
}
