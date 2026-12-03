import type { ReactNode } from "react";
import type { Metadata, Viewport } from "next";
import { Fraunces, Inter } from "next/font/google";
import "./globals.css";

const fraunces = Fraunces({
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
  weight: ["400", "500", "600", "700"],
  style: ["normal", "italic"],
});

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

// No maximumScale / userScalable: blocking pinch-zoom is an accessibility
// regression.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export const metadata: Metadata = {
  title: "LocalGPT -- a town guide that cites its sources",
  description:
    "A Weymouth town-guide chatbot built to learn retrieval-augmented generation and prompt-injection defences.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-GB" className={`${fraunces.variable} ${inter.variable}`}>
      <body className="min-h-screen bg-chalk text-ink">
        <a
          href="#main"
          className="sr-only z-50 rounded-full bg-harbour-navy px-4 py-2 text-sm font-medium text-chalk focus:not-sr-only focus:absolute focus:left-4 focus:top-4"
        >
          Skip to content
        </a>
        <main id="main">{children}</main>
      </body>
    </html>
  );
}
