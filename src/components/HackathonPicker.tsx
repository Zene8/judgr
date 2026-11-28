"use client";

import { useRouter } from "next/navigation";

export interface HackathonChoice {
  id: string;
  title: string;
  joined?: boolean;
}

export function eventHref(path: string, eventId: string): string {
  return `${path}?${new URLSearchParams({ event: eventId })}`;
}

export function HackathonPicker({ events, selected, path }: {
  events: HackathonChoice[];
  selected?: string;
  path: string;
}) {
  const router = useRouter();
  if (!events.length) return null;
  return (
    <label className="flex items-center gap-2 text-xs font-medium text-[#525252]">
      Hackathon
      <select value={selected ?? ""} onChange={(event) => router.push(eventHref(path, event.target.value))}
        className="rounded-md border border-[#e5e5e5] bg-white px-3 py-2 text-xs text-[#0a0a0a]">
        {!events.some((event) => event.id === selected) && <option value="" disabled>Select a hackathon</option>}
        {events.map((event) => <option key={event.id} value={event.id}>{event.title}</option>)}
      </select>
    </label>
  );
}
