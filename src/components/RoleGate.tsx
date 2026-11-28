"use client";

import Link from "next/link";
import { useState } from "react";

interface RoleGateProps {
  requiredRole: "judge";
  onAuthenticated: () => void;
}

export function RoleGate({ requiredRole, onAuthenticated }: RoleGateProps) {
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const demoHint = "judge-demo";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: requiredRole, passcode }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Authentication failed");
        return;
      }
      onAuthenticated();
    } catch {
      setError("Network error while authenticating");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-md rounded-md border border-[#e5e5e5] bg-white p-6">
      <h2 className="text-lg font-bold tracking-tight text-[#0a0a0a] capitalize">
        {requiredRole} Access
      </h2>
      <p className="mt-1 text-xs text-[#525252]">
        Enter your {requiredRole} passcode or{" "}
        <Link href="/login" className="font-medium text-[#ff5400] underline">
          sign in with an account
        </Link>
        .
      </p>

      <form onSubmit={handleSubmit} className="mt-5 space-y-4">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[#0a0a0a]">
            Passcode
          </label>
          <input
            type="password"
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
            placeholder={`Enter ${requiredRole} passcode`}
            className="w-full rounded-md border border-[#e5e5e5] bg-white px-3.5 py-2 text-sm text-[#0a0a0a] focus:border-[#ff5400] focus:outline-none"
            required
          />
          <p className="mt-1.5 text-xs text-[#525252]">
            Demo passcode:{" "}
            <code className="rounded-md bg-[#fafafa] px-1.5 py-0.5 font-mono text-[#0a0a0a]">
              {demoHint}
            </code>
          </p>
        </div>

        {error && (
          <div className="rounded-md border border-[#ff4800] bg-[#fff4ed] px-3 py-2 text-xs text-[#ff4800]">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full rounded-md bg-[#ff5400] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#ff4800] disabled:opacity-50"
        >
          {loading ? "Verifying..." : `Continue as ${requiredRole}`}
        </button>
      </form>
    </div>
  );
}
