import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { RefCatch } from "./components/RefCatch.tsx";

const outfit = localFont({
  src: "./fonts/Outfit.ttf",
  weight: "100 900",
  display: "swap",
  variable: "--font-outfit",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://vado.digital"),
  title: "Vado. One SIM. No borders.",
  description:
    "One eSIM that works wherever you land. No plans, nothing expires, paid from your wallet. Built on Robinhood Chain.",
  openGraph: {
    title: "Vado",
    description: "One SIM. No borders. The last SIM you'll ever buy.",
    images: ["/og.png"],
    url: "https://vado.digital",
  },
  twitter: { card: "summary_large_image", site: "@vadodigital", images: ["/og.png"] },
};

export const viewport: Viewport = { themeColor: "#1F1E1C" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={outfit.variable}>
      <body>{children}<RefCatch /></body>
    </html>
  );
}
