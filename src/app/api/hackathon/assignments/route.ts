import { NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser, toPublicSubmission } from "@/lib/security";
import { reallocateOrganizerProjects } from "@/lib/store";

const requestSchema = z.object({
  eventId: z.string().min(1),
  projectId: z.string().min(1).optional(),
});

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user || user.role !== "organizer") {
    return NextResponse.json({ error: "Organizer authentication required." }, { status: 403 });
  }

  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid allocation request." }, { status: 400 });
  }

  const { eventId, projectId } = parsed.data;
  const projects = await reallocateOrganizerProjects(eventId, user.id, projectId);
  if (!projects) {
    return NextResponse.json({ error: "Assignments are unavailable for this event or project." }, { status: 404 });
  }

  return NextResponse.json({ submissions: projects.map((project) => toPublicSubmission(project, "organizer")) });
}
