import { BuiltWith } from "@/components/BuiltWith";
import { Custody } from "@/components/Custody";
import { Earn } from "@/components/Earn";
import { Footer } from "@/components/Footer";
import { Hero } from "@/components/Hero";
import { Launch } from "@/components/Launch";
import { Clicks, MiniBar } from "@/components/Nav";
import { Reveal } from "@/components/Reveal";
import { Tools } from "@/components/Tools";
import { Wall } from "@/components/Wall";
import { liveTape, openStocks } from "@/lib/data";
import { EXAMPLE_TAPE } from "@/lib/tape";

/** Landing: 7 sections including the footer, plus the thin "built with" strip under the hero. */
export default async function Home() {
  // live is null when the indexer or the hidden list is not reachable; stocks is empty while none is open
  const [live, stocks] = await Promise.all([liveTape(), openStocks()]);
  return (
    <>
      <Hero />
      <MiniBar />
      <main>
        <BuiltWith stocks={stocks.length > 0} />
        <Launch stocks={stocks} />
        <Earn tape={live ?? EXAMPLE_TAPE} live={!!live} stock={stocks[0]?.symbol} />
        <Wall />
        <Custody />
        <Tools />
      </main>
      <Footer />
      <Reveal />
      <Clicks />
    </>
  );
}
