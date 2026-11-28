"use client";

import { useState, type FormEvent } from "react";

export function PrivacyAccountForm() {
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = new FormData(event.currentTarget).get("name");
    setSaving(true);
    setStatus("");
    try {
      const result = await fetch("/api/privacy/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data = await result.json();
      setStatus(result.ok ? "Your account name was updated." : data.error);
    } catch {
      setStatus("Could not save your name. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-2">
      <label htmlFor="privacy-account-name" className="block">Correct your account name while signed in</label>
      <input id="privacy-account-name" name="name" required minLength={2} maxLength={80} className="rounded border px-3 py-1" />
      <button disabled={saving} className="ml-2 rounded border px-3 py-1">Save name</button>
      <p role="status">{status}</p>
    </form>
  );
}
