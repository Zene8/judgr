import { reviewSubmission, usesAiJudging } from "@/lib/automatic-review";
import crypto from "node:crypto";
import { after, NextResponse } from "next/server";
import { z } from "zod";
import {
  extractDevpostSoftwareLinks,
  isAllowedDevpostUrl,
  parseDevpostCsv,
  parseDevpostProjectHtml,
  type ImportedDevpostDraft,
} from "@/lib/devpost-import";
import { canOrganizeEvent, getCurrentRole, getRequestHackathon, toPublicSubmission } from "@/lib/security";
import {
  createSubmission,
  getHackathonById,
  listSubmissions,
} from "@/lib/store";
import type { Submission } from "@/lib/types";

const importSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("url"),
    url: z.string().trim().url().max(500),
    hackathonId: z.string().trim().optional(),
  }),
  z.object({
    mode: z.literal("csv"),
    csvText: z.string().trim().min(10).max(1_000_000),
    hackathonId: z.string().trim().optional(),
  }),
]);

async function fetchDevpostHtml(url: string): Promise<string | null> {
  if (!isAllowedDevpostUrl(url)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; JudgrImporter/1.0; +https://vercel.com)",
        Accept: "text/html,application/xhtml+xml",
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export const maxDuration = 300;

export async function POST(request: Request) {
  const role = await getCurrentRole();
  if (role !== "organizer") {
    return NextResponse.json(
      { error: "Organizer authentication required" },
      { status: 403 }
    );
  }

  const config = await getRequestHackathon();
  if (!config) {
    return NextResponse.json(
      { error: "Create an active hackathon before importing submissions." },
      { status: 400 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = importSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid import payload" },
      { status: 400 }
    );
  }

  let drafts: ImportedDevpostDraft[] = [];

  if (parsed.data.mode === "csv") {
    drafts = parseDevpostCsv(parsed.data.csvText);
    if (drafts.length === 0) {
      return NextResponse.json(
        {
          error:
            "No valid Devpost rows found. Make sure your CSV has a 'Project Title' column.",
        },
        { status: 400 }
      );
    }
  } else {
    const targetUrl = parsed.data.url;
    if (!isAllowedDevpostUrl(targetUrl)) {
      return NextResponse.json(
        { error: "URL must be a devpost.com project or hackathon gallery URL." },
        { status: 400 }
      );
    }
    const html = await fetchDevpostHtml(targetUrl);
    if (!html) {
      return NextResponse.json(
        {
          error:
            "Could not fetch Devpost page (it may be private or rate-limited). Try exporting your Devpost CSV and using CSV Import.",
        },
        { status: 502 }
      );
    }

    if (targetUrl.includes("/software/")) {
      drafts = [parseDevpostProjectHtml(html, targetUrl)];
    } else {
      const links = extractDevpostSoftwareLinks(html);
      if (links.length === 0) {
        return NextResponse.json(
          {
            error:
              "No /software/ project links found on that Devpost page. Try a direct /software/... URL or Devpost CSV export.",
          },
          { status: 400 }
        );
      }
      const pages = await Promise.all(
        links.slice(0, 15).map(async (link) => {
          const pageHtml = await fetchDevpostHtml(link);
          return pageHtml ? parseDevpostProjectHtml(pageHtml, link) : null;
        })
      );
      drafts = pages.filter((p): p is ImportedDevpostDraft => p !== null);
    }
  }

  const targetHackathonId = parsed.data.hackathonId || config.id;
  const target = await getHackathonById(targetHackathonId);
  if (!target || !(await canOrganizeEvent(targetHackathonId))) {
    return NextResponse.json({ error: "Hackathon not found" }, { status: 404 });
  }
  const existing = await listSubmissions(targetHackathonId);
  const existingTitles = new Set(
    existing.map((s) => s.projectTitle.trim().toLowerCase())
  );

  const now = new Date().toISOString();
  const created: Submission[] = [];
  let skippedCount = 0;

  for (const draft of drafts) {
    if (existingTitles.has(draft.projectTitle.trim().toLowerCase())) {
      skippedCount++;
      continue;
    }
    existingTitles.add(draft.projectTitle.trim().toLowerCase());

    const sub: Submission = {
      id: `sub-${crypto.randomUUID().slice(0, 8)}`,
      hackathonId: targetHackathonId,
      projectTitle: draft.projectTitle,
      tagline: draft.tagline,
      teamName: draft.teamName,
      teamMembers: draft.teamMembers,
      builtWith: draft.builtWith,
      contactEmail: draft.contactEmail,
      platformSelected: draft.platformSelected,
      codeRepoUrl: draft.codeRepoUrl,
      demoVideoUrl: draft.demoVideoUrl,
      presentationUrl: null,
      photoUrls: draft.photoUrls,
      markdownBlurb: draft.markdownBlurb,
      customFieldResponses: {},
      publicDisplay: false,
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
    await createSubmission(sub);
    created.push(sub);
  }

  if (created.length && usesAiJudging(target)) {
    after(async () => {
      for (let index = 0; index < created.length; index += 4) {
        await Promise.all(created.slice(index, index + 4).map((sub) => reviewSubmission(sub.id)));
      }
    });
  }

  return NextResponse.json(
    {
      importedCount: created.length,
      skippedCount,
      submissions: created.map((s) => toPublicSubmission(s, role)),
    },
    { status: 201 }
  );
}
