import { getOverallWinners } from "@/lib/challenges";
import { NextResponse } from "next/server";
import { canManageSubmission, canOrganizeEvent, canRunSubmissionInterview, getCurrentRole, getSessionUser, toPublicSubmission } from "@/lib/security";
import { eraseSubmission, getHackathonById, getSubmissionById, listSubmissions, updateSubmission } from "@/lib/store";
import { z } from "zod";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const gallery = new URL(request.url).searchParams.get("scope") === "gallery";
  const role = gallery ? "public" : await getCurrentRole();
  const submission = await getSubmissionById(id);

  if (!submission || (submission.publicDisplay !== true && (gallery || !(await canManageSubmission(submission))))) {
    return NextResponse.json(
      { error: "Submission not found" },
      { status: 404 }
    );
  }

  const hackathon = await getHackathonById(submission.hackathonId);
  const canEraseSubmission = !gallery && await canOrganizeEvent(submission.hackathonId);
  return NextResponse.json({
    submission: toPublicSubmission(submission, role === "organizer" && !canEraseSubmission ? "public" : role),
    canEditPrivacy: !gallery && !!submission.ownerId && submission.ownerId === (await getSessionUser())?.id,
    canEraseSubmission,
    overallWinner: hackathon?.winnersAnnounced === true &&
      getOverallWinners(await listSubmissions(hackathon.id), hackathon).some((project) => project.id === id),
    canRunInterview: !gallery && await canRunSubmissionInterview(submission),
    hackathon: hackathon && {
      stage: hackathon.stage,
      winnersAnnounced: hackathon.winnersAnnounced,
      judgingMode: hackathon.judgingMode,
      aiCapabilities: hackathon.aiCapabilities,
      customFields: hackathon.customFields,
      challenges: hackathon.challenges,
    },
  });
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const submission = await getSubmissionById(id);
  const user = await getSessionUser();
  if (!submission || !user || !submission.ownerId || submission.ownerId !== user.id) return NextResponse.json({ error: "Submission not found" }, { status: 404 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  const parsed = z.object({ publicDisplay: z.boolean(), retainAfterEvent: z.boolean() }).safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid choices" }, { status: 400 });
  const updated = await updateSubmission(id, (current) => ({ ...current, ...parsed.data }));
  if (!updated) return NextResponse.json({ error: "Submission not found" }, { status: 404 });
  return NextResponse.json({ submission: toPublicSubmission(updated, user.role) });
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  if (request.headers.get("sec-fetch-site") === "cross-site" || await getCurrentRole() !== "organizer") {
    return NextResponse.json({ error: "Organizer authentication required" }, { status: 403 });
  }
  const { id } = await context.params;
  const submission = await getSubmissionById(id);
  if (!submission || !(await canOrganizeEvent(submission.hackathonId)) || !(await eraseSubmission(id))) {
    return NextResponse.json({ error: "Submission not found" }, { status: 404 });
  }
  return new NextResponse(null, { status: 204 });
}
