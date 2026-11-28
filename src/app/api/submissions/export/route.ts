import { NextResponse } from "next/server";
import { challengeScore, getOverallWinners } from "@/lib/challenges";
import { canOrganizeEvent, getCurrentRole, getRequestHackathon, maskEmail } from "@/lib/security";
import { getHackathonById, listSubmissions } from "@/lib/store";
import { uploadIdFromRef } from "@/lib/upload-rules";

function csvEscape(val: string | number | null | undefined): string {
  const str = val === null || val === undefined ? "" : String(val);
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * GET /api/submissions/export
 * Organizer-only Excel-compatible CSV export of all submissions, scores, and winners.
 */
export async function GET(request: Request) {
  const role = await getCurrentRole();
  if (role !== "organizer") {
    return NextResponse.json(
      { error: "Organizer authentication required" },
      { status: 403 }
    );
  }

  const eventId = new URL(request.url).searchParams.get("event");
  const config = eventId ? await getHackathonById(eventId) : await getRequestHackathon();

  if (!config || !(await canOrganizeEvent(config.id))) {
    return NextResponse.json(
      { error: "No active hackathon to export." },
      { status: 404 }
    );
  }
  const submissions = await listSubmissions(config.id);
  const overallWinnerIds = new Set(getOverallWinners(submissions, config).map((submission) => submission.id));
  // Uploaded files are stored as site paths; make them clickable in the sheet.
  const origin = new URL(request.url).origin;
  const link = (value: string | null | undefined) =>
    value && uploadIdFromRef(value) ? origin + value : (value ?? "");

  const customFields = config.customFields ?? [];
  const challenges = config.challenges ?? [];
  const headers = [
    "Submission ID",
    "Project Title",
    "Tagline",
    "Team Name",
    "Team Members",
    "Contact Email (Masked)",
    "Platform",
    "Code Repo URL",
    "Demo Video URL",
    "Presentation URL",
    "AI Q&A Status",
    "AI Score",
    "Human Judge Count",
    "Human Avg Score",
    "Final Score",
    "Overall Winner",
    ...customFields.map((f) => f.label),
    ...challenges.flatMap((c) => [
      `${c.name} - Entered`,
      `${c.name} - Score`,
      `${c.name} - Award`,
    ]),
  ];

  const rows = submissions.map((s) => {
    const humanAvg =
      s.humanScores.length > 0
        ? Math.round(
            (s.humanScores.reduce((a, h) => a + h.overallScore, 0) /
              s.humanScores.length) *
              100
          ) / 100
        : "";

    return [
      s.id,
      s.projectTitle,
      s.tagline,
      s.teamName,
      s.teamMembers.join("; "),
      maskEmail(s.contactEmail),
      s.platformSelected ?? "",
      link(s.codeRepoUrl),
      link(s.demoVideoUrl),
      link(s.presentationUrl),
      s.interview.status,
      s.interview.aiEvaluation?.overallScore ?? "",
      s.humanScores.length,
      humanAvg,
      s.finalBlendedScore ?? "",
      overallWinnerIds.has(s.id) ? "Yes" : "",
      ...customFields.map((f) => {
        const val = s.customFieldResponses?.[f.id];
        return val === undefined ? "" : String(val);
      }),
      ...challenges.flatMap((c) =>
        s.challengeIds?.includes(c.id)
          ? [
              "Yes",
              challengeScore(s, c, config) ?? "",
              s.challengeAwards?.[c.id] ?? "",
            ]
          : ["No", "", ""]
      ),
    ]
      .map(csvEscape)
      .join(",");
  });

  const csv = [headers.map(csvEscape).join(","), ...rows].join("\r\n");

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${config.id}-submissions.csv"`,
    },
  });
}
