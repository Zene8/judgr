import { NextResponse } from "next/server";
import { canOrganizeEvent, getCurrentRole, toPublicSubmission } from "@/lib/security";
import { getSubmissionById, updateSubmission } from "@/lib/store";
import { winnerAssignSchema } from "@/lib/validation";

/**
 * PUT /api/submissions/[id]/winner
 * Organizer-only endpoint to assign or clear a challenge award.
 */
export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const role = await getCurrentRole();
  if (role !== "organizer") {
    return NextResponse.json(
      { error: "Organizer authentication required" },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  const submission = await getSubmissionById(id);
  if (!submission || !(await canOrganizeEvent(submission.hackathonId))) {
    return NextResponse.json({ error: "Submission not found" }, { status: 404 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = winnerAssignSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid winner payload" },
      { status: 400 }
    );
  }

  const award =
    parsed.data.winnerAward && parsed.data.winnerAward.length > 0
      ? parsed.data.winnerAward
      : null;

  const { challengeId } = parsed.data;
  if (!submission.challengeIds?.includes(challengeId)) {
    return NextResponse.json({ error: "This project did not enter that challenge." }, { status: 400 });
  }

  const updated = await updateSubmission(id, (current) => {
    const challengeAwards = { ...current.challengeAwards };
    if (award) challengeAwards[challengeId] = award;
    else delete challengeAwards[challengeId];
    return { ...current, challengeAwards };
  });

  if (!updated) {
    return NextResponse.json(
      { error: "Submission not found" },
      { status: 404 }
    );
  }

  return NextResponse.json({
    submission: toPublicSubmission(updated, role),
  });
}
