import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { canOrganizeEvent, getRequestHackathon, getSessionUser } from "@/lib/security";
import { HACKATHON_TEMPLATE } from "@/lib/seed";
import {
  createHackathon,
  getHackathonById,
  joinHackathon,
  listJoinedHackathonIds,
  listAllSubmissions,
  listHackathons,
  updateHackathonConfig,
} from "@/lib/store";
import type { HackathonConfig, Submission } from "@/lib/types";
import { hackathonUpdateSchema } from "@/lib/validation";

const createHackathonSchema = z.object({
  title: z.string().trim().min(2).max(120),
  tagline: z.string().trim().min(2).max(200),
  description: z.string().trim().max(4000).default(""),
  prizesSummary: z.string().trim().max(1000).default(""),
  rulesSummary: z.string().trim().max(2000).default(""),
  endsAt: z.iso.datetime().nullable().optional(),
  promoted: z.boolean().default(false),
});

const selectHackathonSchema = z.object({
  action: z.literal("select"),
  hackathonId: z.string().min(1),
});

function isSubmissionJudged(sub: Submission, config: HackathonConfig): boolean {
  const hasAi = Boolean(sub.interview.aiEvaluation);
  const hasHumans = sub.humanScores.length >= config.requiredJudgesPerProject;
  if (config.judgingMode === "ai_only") return hasAi;
  if (config.judgingMode === "human_only") return hasHumans;
  return hasAi && hasHumans;
}

export async function GET(request: Request) {
  try {
    return await getHackathons(request);
  } catch (error) {
    console.error("Could not load hackathons", error);
    return NextResponse.json({ error: "Could not load hackathons. Try again." }, { status: 503 });
  }
}

async function getHackathons(request: Request) {
  const query = new URL(request.url).searchParams;
  const eventParam = query.get("event")?.trim() || null;
  const publicScope = query.get("scope") === "public";
  const [defaultHackathon, requestedHackathon, all, user, allSubmissions] =
    await Promise.all([
      eventParam ? Promise.resolve(null) : getRequestHackathon(publicScope ? "public" : undefined),
      eventParam ? getHackathonById(eventParam) : Promise.resolve(null),
      listHackathons(),
      getSessionUser(),
      listAllSubmissions(),
    ]);

  if (eventParam && !requestedHackathon) {
    return NextResponse.json(
      { error: "Hackathon not found", hackathon: null, hackathons: [] },
      { status: 404 }
    );
  }

  const selectedHackathon = eventParam ? requestedHackathon : defaultHackathon;
  const hackathon = selectedHackathon && { ...selectedHackathon };
  if (hackathon) delete (hackathon as HackathonConfig & { livePitchConfig?: unknown }).livePitchConfig;
  const visibleHackathon =
    hackathon && !hackathon.organizerIds?.includes(user?.id ?? "")
      ? {
          ...hackathon,
          invites: undefined,
          organizerEmails: undefined,
          organizerIds: undefined,
        }
      : hackathon;

  const isOrganizer = user?.role === "organizer";
  const joined = user ? await listJoinedHackathonIds(user.id) : new Set<string>();
  if (user) {
    for (const submission of allSubmissions) {
      if (submission.ownerId === user.id) joined.add(submission.hackathonId);
    }
  }
  const visibleList = all.hackathons.filter(
    (h) => publicScope || !isOrganizer || h.organizerIds?.includes(user.id)
  );

  return NextResponse.json({
    hackathon: visibleHackathon,
    activeHackathonId: hackathon?.id ?? null,
    joined: !!hackathon && joined.has(hackathon.id),
    hackathons: visibleList.map((h) => {
      const eventSubs = allSubmissions.filter((s) => s.hackathonId === h.id);
      if (publicScope || !isOrganizer) {
        const publicSubCount = eventSubs.filter(
          (s) => s.publicDisplay === true
        ).length;
        return {
          id: h.id,
          joined: joined.has(h.id),
          organizing: isOrganizer && Boolean(h.organizerIds?.includes(user.id)),
          title: h.title,
          tagline: h.tagline,
          description: h.description,
          prizesSummary: h.prizesSummary,
          stage: h.stage,
          endsAt: h.endsAt ?? null,
          judgingMode: h.judgingMode,
          winnersAnnounced: h.winnersAnnounced,
          promoted: Boolean(h.promoted),
          submissionCount: eventSubs.length,
          publicSubmissionCount: publicSubCount,
          challengeCount: (h.challenges ?? []).length,
          criteriaCount: h.criteria.length,
        };
      }
      const judgedCount = eventSubs.filter((s) =>
        isSubmissionJudged(s, h)
      ).length;
      return {
        id: h.id,
        title: h.title,
        tagline: h.tagline,
        stage: h.stage,
        endsAt: h.endsAt ?? null,
        judgingMode: h.judgingMode,
        winnersAnnounced: h.winnersAnnounced,
        promoted: Boolean(h.promoted),
        updatedAt: h.updatedAt,
        submissionCount: eventSubs.length,
        judgedCount,
        challengeCount: (h.challenges ?? []).length,
        organizerCount: (h.organizerIds ?? []).length,
      };
    }),
  });


}

function selectEvent(response: NextResponse, id: string) {
  response.cookies.set("judgr_event", id, { httpOnly: true, sameSite: "lax", path: "/", secure: process.env.NODE_ENV === "production" });
  return response;
}

export async function POST(request: Request) {
  const user = await getSessionUser();
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const join = z.object({ action: z.literal("join"), hackathonId: z.string().min(1) }).safeParse(body);
  if (join.success) {
    if (!user || user.id.startsWith("pass-")) {
      return NextResponse.json({ error: "Sign in with an account to join." }, { status: 401 });
    }
    if (!(await joinHackathon(join.data.hackathonId, user.id))) {
      return NextResponse.json({ error: "Hackathon not found." }, { status: 404 });
    }
    return selectEvent(NextResponse.json({ joined: true }), join.data.hackathonId);
  }

  if (!user || user.role !== "organizer") {
    return NextResponse.json({ error: "Organizer authentication required" }, { status: 403 });
  }

  const selectParsed = selectHackathonSchema.safeParse(body);
  if (selectParsed.success) {
    const selected = await getHackathonById(selectParsed.data.hackathonId);
    if (!selected?.organizerIds?.includes(user.id)) {
      return NextResponse.json(
        { error: "Hackathon not found" },
        { status: 404 }
      );
    }
    return selectEvent(NextResponse.json({ hackathon: selected }), selected.id);
  }

  const createParsed = createHackathonSchema.safeParse(body);
  if (!createParsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: createParsed.error.flatten() },
      { status: 400 }
    );
  }

  const slug = createParsed.data.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 28);

  const created = await createHackathon({
    ...structuredClone(HACKATHON_TEMPLATE),
    id: `${slug || "hack"}-${crypto.randomUUID().slice(0, 4)}`,
    title: createParsed.data.title,
    tagline: createParsed.data.tagline,
    description: createParsed.data.description || createParsed.data.tagline,
    prizesSummary: createParsed.data.prizesSummary,
    rulesSummary: createParsed.data.rulesSummary,
    endsAt: createParsed.data.endsAt ?? null,
    promoted: createParsed.data.promoted,
    organizerEmails: user.email ? [user.email.toLowerCase()] : [],
    organizerIds: [user.id],
    invites: [],
    updatedAt: new Date().toISOString(),
  });

  return selectEvent(NextResponse.json({ hackathon: created }, { status: 201 }), created.id);
}

export async function PUT(request: Request) {
  const eventId = new URL(request.url).searchParams.get("event");
  const current = eventId ? await getHackathonById(eventId) : await getRequestHackathon();
  if (!current || !(await canOrganizeEvent(current.id))) {
    return NextResponse.json(
      { error: "Organizer authentication required" },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = hackathonUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Validation failed",
        details: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const updated = await updateHackathonConfig({
    ...current,
    ...parsed.data,
  });

  return NextResponse.json({ hackathon: updated });
}
