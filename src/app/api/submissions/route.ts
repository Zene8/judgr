import { getOverallWinners } from "@/lib/challenges";
import { reviewSubmission, usesAiJudging } from "@/lib/automatic-review";
import crypto from "node:crypto";
import { after, NextResponse } from "next/server";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { getRequestHackathon, getSessionUser, judgeCanAccess, toPublicSubmission } from "@/lib/security";
import {
  createSubmission,
  getHackathonById,
  listOrganizerProjects,
  listSubmissions,
} from "@/lib/store";
import { claimUploads } from "@/lib/uploads";
import { parseGitHubRepo, uploadIdFromRef, type UploadKind } from "@/lib/upload-rules";
import { buildSubmissionSchema } from "@/lib/validation";
import { privacyConfigurationReady } from "@/lib/privacy-config";
import type { Submission } from "@/lib/types";

/** True only when GitHub says the repository is missing or private. */
async function isRepoMissing({ owner, repo }: { owner: string; repo: string }) {
  try {
    const res = await fetch(`https://github.com/${owner}/${repo}`, {
      method: "HEAD",
      signal: AbortSignal.timeout(4000),
    });
    return res.status === 404;
  } catch {
    // Don't block a submission because GitHub is unreachable.
    return false;
  }
}

export async function GET(request: Request) {
  const user = await getSessionUser();
  const role = user?.role ?? "public";
  const query = new URL(request.url).searchParams;
  const eventId = query.get("event");
  const scope = query.get("scope");
  const publicScope = scope === "gallery" || scope === "mine";
  const event = eventId ? await getHackathonById(eventId)
    : await getRequestHackathon(publicScope ? "public" : undefined);
  const isOrganizer = role === "organizer" && !!user && event?.organizerIds?.includes(user.id);
  const isJudge = judgeCanAccess(user, event);
  if (eventId && (event?.id !== eventId || (role === "organizer" && !isOrganizer && !publicScope))) {
    return NextResponse.json({ error: "Hackathon not found" }, { status: 404 });
  }
  const submissions = event && isOrganizer && !scope
    ? await listOrganizerProjects(event)
    : event ? await listSubmissions(event.id) : [];
  const overallWinnerIds = scope === "gallery" && event?.winnersAnnounced
    ? getOverallWinners(submissions, event).filter((submission) => submission.publicDisplay === true).map((submission) => submission.id)
    : [];
  return NextResponse.json({
    overallWinnerIds,
    submissions: submissions.filter((s) => {
      if (scope === "mine") return !!s.ownerId && s.ownerId === user?.id;
      if (scope === "gallery") return s.publicDisplay === true;
      return isOrganizer || isJudge || s.publicDisplay === true || (!!s.ownerId && s.ownerId === user?.id);
    }).map((s) => ({ ...toPublicSubmission(s, !publicScope && (isOrganizer || isJudge) ? role : "public"), ...(!publicScope && isJudge && user ? { recusedIds: s.recusedIds?.includes(user.id) ? [user.id] : [] } : {}) })),
  });
}

export const maxDuration = 120;

export async function POST(request: Request) {
  if (!privacyConfigurationReady()) {
    return NextResponse.json({ error: "Submissions are unavailable until the organizer completes privacy configuration." }, { status: 503 });
  }
  const user = await getSessionUser();
  if (!user || user.id.startsWith("pass-")) return NextResponse.json({ error: "Please sign in with an account to submit." }, { status: 401 });
  const ip = getClientIp(request);
  const rl = checkRateLimit(`submit:${ip}`, 10, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Please wait before submitting again." },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const requestedHackathonId =
    body &&
    typeof body === "object" &&
    typeof (body as { hackathonId?: unknown }).hackathonId === "string"
      ? (body as { hackathonId: string }).hackathonId.trim()
      : "";

  const config = requestedHackathonId
    ? await getHackathonById(requestedHackathonId)
    : await getRequestHackathon("public");
  if (!config) {
    return NextResponse.json(
      {
        error: requestedHackathonId
          ? "The requested hackathon could not be found."
          : "No active hackathon is configured yet.",
      },
      { status: requestedHackathonId ? 404 : 400 }
    );
  }
  if (!config.endsAt || !Number.isFinite(Date.parse(config.endsAt))) {
    return NextResponse.json({ error: "The organizer must set the hackathon end time before submissions open." }, { status: 503 });
  }
  if (Date.now() >= Date.parse(config.endsAt)) return NextResponse.json({ error: "The hackathon has ended." }, { status: 400 });
  if (config.stage === "completed" || config.winnersAnnounced) {
    return NextResponse.json(
      { error: "Submissions are closed for this hackathon." },
      { status: 400 }
    );
  }

  const schema = buildSubmissionSchema(config);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Submission validation failed",
        details: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const now = new Date().toISOString();
  const data = parsed.data;
  const submissionId = `sub-${crypto.randomUUID().slice(0, 8)}`;

  const repo = parseGitHubRepo(data.codeRepoUrl ?? "");
  if (repo && (await isRepoMissing(repo))) {
    return NextResponse.json(
      { error: "That GitHub repository was not found. Make it public, or upload a .zip instead." },
      { status: 400 }
    );
  }
  const candidates: [string | null | undefined, UploadKind][] = [
    [data.codeRepoUrl, "code"],
    [data.demoVideoUrl, "video"],
    [data.presentationUrl, "presentation"],
    ...((data.photoUrls ?? []) as string[]).map((ref): [string, UploadKind] => [ref, "photo"]),
  ];
  const files = candidates.flatMap(([ref, kind]) =>
    ref && uploadIdFromRef(ref) ? [{ ref, kind }] : []
  );
  const fileError = await claimUploads(files, user.id, submissionId);
  if (fileError) return NextResponse.json({ error: fileError }, { status: 400 });

  const newSubmission: Submission = {
    id: submissionId,
    ownerId: user.id,
    publicDisplay: data.publicDisplay,
    retainAfterEvent: data.retainAfterEvent,
    hackathonId: config.id,
    projectTitle: data.projectTitle,
    tagline: data.tagline,
    teamName: data.teamName,
    teamMembers: data.teamMembers,
    teamRoster: data.teamRoster,
    builtWith: data.builtWith,
    contactEmail: data.contactEmail,
    platformSelected: data.platformSelected ?? null,
    codeRepoUrl: data.codeRepoUrl ?? null,
    demoVideoUrl: data.demoVideoUrl ?? null,
    presentationUrl: data.presentationUrl ?? null,
    photoUrls: data.photoUrls ?? [],
    markdownBlurb: data.markdownBlurb ?? null,
    customFieldResponses: data.customFieldResponses ?? {},
    challengeIds: data.challengeIds,
    dataConsentAccepted: true,
    consentTimestamp: now,
    interview: {
      status: "pending",
      questions: [],
      aiEvaluation: null,
    },
    humanScores: [],
    finalBlendedScore: null,
    createdAt: now,
    updatedAt: now,
  };

  await createSubmission(newSubmission);
  if (usesAiJudging(config)) after(() => reviewSubmission(newSubmission.id));

  return NextResponse.json(
    { submission: toPublicSubmission(newSubmission, "public") },
    { status: 201 }
  );
}
