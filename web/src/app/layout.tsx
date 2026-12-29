import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import Script from "next/script";
import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { Sprite } from "@/components/Icons";
import { LangProvider } from "@/components/Lang";
import { LiveProvider } from "@/components/Live";
import { LANG_COOKIE } from "@/lib/i18n";
import "./globals.css";

// Self-hosted variable fonts (Archivo has a width axis: the engraved numerals use font-stretch).
const archivo = localFont({
  src: "./fonts/Archivo-var.ttf",
  weight: "100 900",
  variable: "--font-archivo",
  display: "swap",
  declarations: [{ prop: "font-stretch", value: "62% 125%" }],
});
const mono = localFont({ src: "./fonts/JetBrainsMono-var.ttf", weight: "100 800", variable: "--font-jbmono", display: "swap" });

const site = process.env.NEXT_PUBLIC_SITE_URL?.trim();
const title = "CAISSON · Launch a coin on X Layer";
const description = "Launch a coin on X Layer in one click. Every trade pays the creator in OKB or USDC. Rules are fixed at launch.";

export const metadata: Metadata = {
  ...(site ? { metadataBase: new URL(site) } : {}),
  title,
  description,
  openGraph: { siteName: "CAISSON", type: "website", title, description },
  twitter: { card: "summary_large_image", title, description },
};

const NOSCRIPT =
  ".js .rv,.js .hero-copy,.js .live,.js .top,.js .stack>*{opacity:1!important;transform:none!important}" +
  ".js .word{opacity:1!important;transform:translate(-50%,.166em)!important}";

export const viewport: Viewport = { themeColor: "#100D0B" };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const lang = (await cookies()).get(LANG_COOKIE)?.value === "zh" ? "zh" : "en";
  return (
    <html lang={lang === "zh" ? "zh-CN" : "en"} data-scroll-behavior="smooth" className={`js ${archivo.variable} ${mono.variable}`} suppressHydrationWarning>
      <body>
        {/* "js" is set by the server (React 19 resets <html> attributes on hydration, so a script cannot add it).
            Without JavaScript nothing is left hidden: */}
        <noscript dangerouslySetInnerHTML={{ __html: `<style>${NOSCRIPT}</style>` }} />
        {/* a reload always opens at the hero, never at the old scroll spot */}
        <Script id="open-at-hero" strategy="beforeInteractive">{"if('scrollRestoration' in history)history.scrollRestoration='manual';"}</Script>
        <Sprite />
        <LangProvider initial={lang}>
          <LiveProvider>{children}</LiveProvider>
        </LangProvider>
      </body>
    </html>
  );
}
