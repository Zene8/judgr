"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";

interface RoleGateProps {
  requiredRole: "judge";
  onAuthenticated: (eventId?: string) => void;
}

export function RoleGate({ requiredRole, onAuthenticated }: RoleGateProps) {
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const eventId = useSearchParams().get("event") ?? undefined;

  const demoHint = process.env.NODE_ENV === "production" ? null : "judge-demo";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: requiredRole, passcode, eventId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Authentication failed");
        return;
      }
      onAuthenticated(data.eventId);
    } catch {
      setError("Network error while authenticating");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-md rounded-md border border-line bg-white p-6">
      <h2 className="text-lg font-bold tracking-tight text-ink capitalize">
        {requiredRole} Access
      </h2>
      <p className="mt-1 text-xs text-muted">
        Enter the judge access code from your organizer or{" "}
        <Link href="/login" className="font-medium text-brand underline">
          sign in with an account
        </Link>
        .
      </p>

      <form onSubmit={handleSubmit} className="mt-5 space-y-4">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-ink">
            Access code
          </label>
          <input
            type="text"
            autoComplete="off"
            autoCapitalize="characters"
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
            placeholder="XXXX-XXXX-XXXX"
            className="w-full rounded-md border border-line bg-white px-3.5 py-2 text-sm text-ink focus:border-brand focus:outline-none"
            required
          />
          {demoHint && (
            <p className="mt-1.5 text-xs text-muted">
              Dev passcode:{" "}
              <code className="rounded-md bg-subtle px-1.5 py-0.5 font-mono text-ink">
                {demoHint}
              </code>
            </p>
          )}
        </div>

        {error && (
          <div className="rounded-md border border-brand-hover bg-brand-tint px-3 py-2 text-xs text-brand-hover">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full rounded-md bg-brand px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-brand-hover disabled:opacity-50"
        >
          {loading ? "Verifying..." : `Continue as ${requiredRole}`}
        </button>
      </form>
    </div>
  );
}
