import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { canOrganizeEvent, getRequestHackathon, getSessionUser } from "@/lib/security";
import { addOrganizerInvite, getHackathonById } from "@/lib/store";

const inviteSchema = z.object({
  email: z.string().trim().email().max(150),
});

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user || user.role !== "organizer") {
    return NextResponse.json(
      { error: "Organizer authentication required" },
      { status: 403 }
    );
  }

  const eventId = new URL(request.url).searchParams.get("event");
  const hackathon = eventId ? await getHackathonById(eventId) : await getRequestHackathon();
  if (!hackathon || !(await canOrganizeEvent(hackathon.id))) {
    return NextResponse.json(
      { error: "Create a hackathon before inviting organizers." },
      { status: 400 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = inviteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Valid organizer email is required" },
      { status: 400 }
    );
  }

  const code = crypto.randomBytes(6).toString("hex");
  const invite = {
    code,
    email: parsed.data.email.toLowerCase(),
    invitedBy: user.email,
    status: "pending" as const,
    createdAt: new Date().toISOString(),
  };

  const updated = await addOrganizerInvite(hackathon.id, invite);
  return NextResponse.json({ invite, hackathon: updated }, { status: 201 });
}
