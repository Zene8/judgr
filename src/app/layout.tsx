import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { Suspense } from "react";
import "./globals.css";
import { Navbar } from "@/components/Navbar";
import Link from "next/link";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "Judgr — Hackathon Submissions & Judging",
  description:
    "Swiss-grid hackathon submission, voice-to-voice AI Q&A, and weighted judging platform.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-white text-[#0a0a0a]">
        <Suspense
          fallback={<div className="h-14 border-b border-[#e5e5e5] bg-white" />}
        >
          <Navbar />
        </Suspense>
        <main className="flex-1 mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:py-10">
          {children}
        </main>
        <footer className="border-t border-[#e5e5e5] bg-[#fafafa] py-5 text-center text-xs text-[#525252]">
          Judgr — Hackathon Judging Platform
          {" · "}<Link href="/privacy" className="underline">Privacy</Link>
        </footer>
      </body>
    </html>
  );
}
