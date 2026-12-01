"use client";

import { Check } from "lucide-react";

export interface ChecklistItem {
  id: string;
  label: string;
  hint: string;
  done: boolean;
  /** Element id to scroll to on the setup tab. */
  target?: string;
}

export function LaunchChecklist({ items, onGo }: { items: ChecklistItem[]; onGo: (target: string) => void }) {
  const remaining = items.filter((item) => !item.done).length;
  if (remaining === 0) return null;
  const done = items.length - remaining;

  return (
    <section aria-labelledby="launch-checklist" className="rounded-xl border border-line bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="launch-checklist" className="font-display text-2xl tracking-tight">Get ready for launch</h2>
        <p className="text-sm text-muted">{done} of {items.length} done</p>
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-subtle" aria-hidden="true">
        <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${(done / items.length) * 100}%` }} />
      </div>
      <ol className="mt-4 divide-y divide-line">
        {items.map((item) => (
          <li key={item.id} className="flex items-start gap-3 py-3">
            <span
              className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                item.done ? "border-ink bg-ink text-paper" : "border-line"
              }`}
            >
              {item.done && <Check aria-hidden="true" className="h-3 w-3" />}
              <span className="sr-only">{item.done ? "Done:" : "To do:"}</span>
            </span>
            <span className="flex-1">
              <span className={`block text-sm font-medium ${item.done ? "text-muted line-through" : ""}`}>{item.label}</span>
              {!item.done && <span className="block text-sm text-muted">{item.hint}</span>}
            </span>
            {!item.done && item.target && (
              <button
                type="button"
                onClick={() => onGo(item.target!)}
                className="shrink-0 rounded-md border border-line px-3 py-1 text-sm font-medium hover:border-ink"
              >
                Go
              </button>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
