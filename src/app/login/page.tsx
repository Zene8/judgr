"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="mx-auto h-64 max-w-md animate-pulse bg-[#fafafa]" />}>
      <LoginContent />
    </Suspense>
  );
}

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const inviteParam = searchParams.get("invite") ?? "";
  const nextParam = searchParams.get("next") ?? "";
  const safeNext =
    nextParam.startsWith("/") && !nextParam.startsWith("//") ? nextParam : null;

  const [mode, setMode] = useState<"login" | "register">(
    inviteParam || searchParams.get("organizer") === "1" ? "register" : "login"
  );
  const [role, setRole] = useState<"organizer" | "participant">(
    inviteParam || searchParams.get("organizer") === "1" ? "organizer" : "participant"
  );
  const [inviteCode, setInviteCode] = useState(inviteParam);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const payload =
        mode === "register"
          ? {
              mode: "register",
              name,
              email,
              password,
              role,
              ...(inviteCode.trim() ? { inviteCode: inviteCode.trim() } : {}),
            }
          : { mode: "login", email, password, ...(inviteParam ? { inviteCode: inviteParam } : {}) };

      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Authentication failed");
        return;
      }
      if (safeNext) {
        router.push(safeNext);
      } else if (data.role === "organizer") {
        router.push("/organizer");
      } else {
        router.push("/submit");
      }
      router.refresh();
    } catch {
      setError("Network error during authentication");
    } finally {
      setLoading(false);
    }
  }

  const inputCls =
    "w-full rounded-md border border-[#e5e5e5] bg-white px-3.5 py-2 text-sm text-[#0a0a0a] focus:border-[#ff5400] focus:outline-none";

  return (
    <div className="mx-auto max-w-md rounded-md border border-[#e5e5e5] bg-white p-6">
      {inviteParam && (
        <div className="mb-4 rounded-md bg-[#fff4ed] px-3 py-2 text-xs font-medium text-[#ff5400]">
          You were invited as a co-organizer. Sign in to your organizer account or create one below.
        </div>
      )}

      <div className="mb-6 flex border-b border-[#e5e5e5]">
        <button
          type="button"
          onClick={() => setMode("login")}
          className={`flex-1 pb-3 text-xs font-semibold transition ${
            mode === "login"
              ? "border-b-2 border-[#ff5400] text-[#0a0a0a]"
              : "text-[#525252]"
          }`}
        >
          Sign in
        </button>
        <button
          type="button"
          onClick={() => setMode("register")}
          className={`flex-1 pb-3 text-xs font-semibold transition ${
            mode === "register"
              ? "border-b-2 border-[#ff5400] text-[#0a0a0a]"
              : "text-[#525252]"
          }`}
        >
          Create account
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {mode === "register" && (
          <>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#0a0a0a]">
                Account Type
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(["participant", "organizer"] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRole(r)}
                    className={`rounded-md border px-3 py-2 text-xs font-semibold capitalize ${
                      role === r
                        ? "border-[#ff5400] bg-[#fff4ed] text-[#ff5400]"
                        : "border-[#e5e5e5] bg-white text-[#525252]"
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#0a0a0a]">
                Full Name
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Alex Rivera"
                className={inputCls}
              />
            </div>

            {role === "organizer" && (
              <div>
                <label className="mb-1 block text-xs font-medium text-[#0a0a0a]">
                  Organizer invite code (optional)
                </label>
                <input
                  type="text"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  placeholder="Paste invite code if joining a team"
                  className={`${inputCls} font-mono text-xs`}
                />
              </div>
            )}
          </>
        )}

        <div>
          <label className="mb-1 block text-xs font-medium text-[#0a0a0a]">
            Email
          </label>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className={inputCls}
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-[#0a0a0a]">
            Password
          </label>
          <input
            type="password"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Minimum 6 characters"
            className={inputCls}
          />
        </div>

        {mode === "register" && <p className="text-xs text-neutral-600">See how Judgr handles account data in the <Link href="/privacy" className="underline">privacy notice</Link>.</p>}

        {error && (
          <div className="rounded-md border border-[#ff4800] bg-[#fff4ed] p-3 text-xs text-[#ff4800]">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full rounded-md bg-[#ff5400] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#ff4800] disabled:opacity-50"
        >
          {loading
            ? "Working..."
            : mode === "register"
              ? `Create ${role} account`
              : "Sign in"}
        </button>
      </form>
    </div>
  );
}
