"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Menu, X } from "lucide-react";
import { JudgrLogo } from "@/components/Logo";
import type { SessionUser } from "@/lib/types";

const NAV_ITEMS = [
  { href: "/", label: "Hub" },
  { href: "/gallery", label: "Gallery" },
  { href: "/submit", label: "Submit" },
  { href: "/candidate", label: "My Projects" },
  { href: "/judge", label: "Judge" },
  { href: "/organizer", label: "Organizer" },
];

export function Navbar() {
  const pathname = usePathname();
  const eventId = useSearchParams().get("event");
  const scopedHref = (href: string) => eventId && href === "/candidate"
    ? `${href}?${new URLSearchParams({ event: eventId })}`
    : href;
  const [user, setUser] = useState<SessionUser | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    fetch("/api/auth")
      .then((r) => r.json())
      .then((d) => setUser(d.user ?? null))
      .catch(() => {});
  }, [pathname]);

  const navItems = NAV_ITEMS.filter(({ href }) => {
    if (href === "/organizer") return user?.role === "organizer";
    if (href === "/judge") return user?.role === "judge" || user?.role === "organizer";
    return true;
  });

  async function handleSignOut() {
    await fetch("/api/auth", { method: "DELETE" });
    window.location.assign("/");
  }

  return (
    <header className="sticky top-0 z-40 border-b border-[#e5e5e5] bg-white">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link
          href="/"
          onClick={() => setOpen(false)}
          className="flex items-center"
        >
          <JudgrLogo className="h-8" showWordmark={true} />
        </Link>

        {/* Desktop Nav */}
        <nav className="hidden items-center gap-1 md:flex">
          {navItems.map(({ href, label }) => {
            const active =
              href === "/" ? pathname === "/" : pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={scopedHref(href)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? "bg-[#ff5400] text-white"
                    : "text-[#525252] hover:bg-[#fafafa] hover:text-[#0a0a0a]"
                }`}
              >
                {label}
              </Link>
            );
          })}
        </nav>

        <div className="hidden items-center gap-2 md:flex">
          {user ? (
            <>
              <span className="rounded-md border border-[#e5e5e5] bg-[#fafafa] px-2.5 py-1 text-xs font-medium text-[#0a0a0a]">
                {user.name}{" "}
                <span className="font-mono text-[11px] uppercase text-[#ff5400]">
                  ({user.role})
                </span>
              </span>
              <button
                type="button"
                onClick={handleSignOut}
                className="rounded-md border border-[#e5e5e5] px-2.5 py-1 text-xs font-medium text-[#525252] hover:border-[#0a0a0a] hover:text-[#0a0a0a]"
              >
                Sign out
              </button>
            </>
          ) : (
            <Link
              href="/login"
              className="rounded-md bg-[#ff5400] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-[#ff4800]"
            >
              Sign in
            </Link>
          )}
        </div>

        {/* Mobile Menu Button */}
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-label="Toggle navigation"
          className="flex h-9 w-9 items-center justify-center rounded-md border border-[#e5e5e5] text-[#0a0a0a] md:hidden"
        >
          {open ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
        </button>
      </div>

      {/* Mobile Dropdown */}
      {open && (
        <nav className="border-t border-[#e5e5e5] bg-white px-4 py-3 md:hidden">
          <div className="grid grid-cols-2 gap-1.5">
            {navItems.map(({ href, label }) => {
              const active =
                href === "/" ? pathname === "/" : pathname.startsWith(href);
              return (
                <Link
                  key={href}
                  href={scopedHref(href)}
                  onClick={() => setOpen(false)}
                  className={`rounded-md px-3 py-2 text-xs font-medium ${
                    active
                      ? "bg-[#ff5400] text-white"
                      : "bg-[#fafafa] text-[#0a0a0a]"
                  }`}
                >
                  {label}
                </Link>
              );
            })}
          </div>
          <div className="mt-3 border-t border-[#e5e5e5] pt-3">
            {user ? (
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#0a0a0a]">
                  {user.name} ({user.role})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    handleSignOut();
                    setOpen(false);
                  }}
                  className="rounded-md border border-[#e5e5e5] px-3 py-1 text-xs font-medium text-[#525252]"
                >
                  Sign out
                </button>
              </div>
            ) : (
              <Link
                href="/login"
                onClick={() => setOpen(false)}
                className="block w-full rounded-md bg-[#ff5400] px-3 py-2 text-center text-xs font-semibold text-white"
              >
                Sign in / Create Account
              </Link>
            )}
          </div>
        </nav>
      )}
    </header>
  );
}
