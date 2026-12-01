import type { Metadata } from "next";
import { Geist, Instrument_Serif, JetBrains_Mono } from "next/font/google";
import { Suspense } from "react";
import "./globals.css";
import { Navbar } from "@/components/Navbar";
import { JudgrLogo } from "@/components/Logo";
import Link from "next/link";
import { contactEmail } from "@/lib/site";

const geist = Geist({
  variable: "--font-geist",
  subsets: ["latin"],
});

const instrumentSerif = Instrument_Serif({
  variable: "--font-instrument-serif",
  subsets: ["latin"],
  weight: "400",
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

export const metadata: Metadata = {
  title: {
    default: "Judgr: fair, fast hackathon judging",
    template: "%s · Judgr",
  },
  description:
    "Collect submissions, give every team a recorded Q&A, and get every ballot in on time. Judging software for hackathon organizers.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geist.variable} ${instrumentSerif.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col bg-paper text-ink">
        <Suspense fallback={<div className="h-14 border-b border-line bg-paper" />}>
          <Navbar />
        </Suspense>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:py-10">
          {children}
        </main>
        <footer className="border-t border-line">
          <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-10 text-sm text-muted sm:flex-row sm:items-start sm:justify-between sm:px-6">
            <div className="space-y-2">
              <JudgrLogo className="h-6" />
              <p className="max-w-xs">Judging software for hackathon organizers.</p>
            </div>
            <nav aria-label="Footer" className="grid grid-cols-2 gap-x-10 gap-y-2">
              <Link href="/#how-it-works" className="hover:text-ink">How it works</Link>
              <Link href="/explore" className="hover:text-ink">Explore events</Link>
              <Link href="/#pricing" className="hover:text-ink">Pricing</Link>
              <Link href="/privacy" className="hover:text-ink">Privacy</Link>
              <Link href="/login?organizer=1" className="hover:text-ink">Start as an organizer</Link>
              {contactEmail && <a href={`mailto:${contactEmail}`} className="hover:text-ink">Contact</a>}
            </nav>
          </div>
        </footer>
      </body>
    </html>
  );
}
