import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

const outfit = localFont({
  src: "./fonts/Outfit.ttf",
  weight: "100 900",
  display: "swap",
  variable: "--font-outfit",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://vado.digital"),
  title: "Vado. Load once, stay connected anywhere.",
  description:
    "A mobile data account you fund from your wallet. One eSIM, charged per megabyte, nothing expires. Built on Robinhood Chain.",
  openGraph: {
    title: "Vado",
    description: "Load once. Stay connected anywhere.",
    images: ["/og.png"],
    url: "https://vado.digital",
  },
  twitter: { card: "summary_large_image", site: "@vadodigital", images: ["/og.png"] },
};

export const viewport: Viewport = { themeColor: "#1F1E1C" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={outfit.variable}>
      <body>{children}</body>
    </html>
  );
}
