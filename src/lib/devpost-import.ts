export interface ImportedDevpostDraft {
  projectTitle: string;
  tagline: string;
  teamName: string;
  teamMembers: string[];
  builtWith: string[];
  contactEmail: string;
  codeRepoUrl: string | null;
  demoVideoUrl: string | null;
  photoUrls: string[];
  markdownBlurb: string | null;
  platformSelected: string | null;
}

function decodeHtml(str: string): string {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function stripTags(html: string): string {
  return decodeHtml(
    html
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/p>/gi, "\n\n")
      .replace(/<\/h[1-6]>/gi, "\n\n")
      .replace(/<li[^>]*>/gi, "- ")
      .replace(/<\/li>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
      .replace(/[ \t]+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  );
}

export function isAllowedDevpostUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") return false;
    const host = u.hostname.toLowerCase();
    return host === "devpost.com" || host.endsWith(".devpost.com");
  } catch {
    return false;
  }
}

export function extractDevpostSoftwareLinks(html: string): string[] {
  const matches = html.matchAll(
    /href=["'](https?:\/\/(?:www\.)?devpost\.com\/software\/[a-zA-Z0-9_-]+)["']/gi
  );
  const unique = new Set<string>();
  for (const m of matches) {
    unique.add(m[1]);
    if (unique.size >= 25) break;
  }
  return Array.from(unique);
}

export function parseDevpostProjectHtml(
  html: string,
  sourceUrl: string
): ImportedDevpostDraft {
  const titleMatch =
    html.match(/<h1[^>]*id=["']app-title["'][^>]*>([\s\S]*?)<\/h1>/i) ||
    html.match(/<meta[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']/i) ||
    html.match(/<title[^>]*>([^<]+)<\/title>/i);

  const rawTitle = titleMatch ? stripTags(titleMatch[1]) : "Devpost Project";
  const projectTitle = rawTitle.replace(/\s*\|\s*Devpost.*$/i, "").trim() || "Devpost Project";

  const taglineMatch =
    html.match(/<p[^>]*class=["'][^"']*large[^"']*["'][^>]*>([\s\S]*?)<\/p>/i) ||
    html.match(/<meta[^>]*property=["']og:description["'][^>]*content=["']([^"']+)["']/i);
  const tagline = taglineMatch
    ? stripTags(taglineMatch[1]).slice(0, 200)
    : `Imported from ${sourceUrl}`;

  const builtWith: string[] = [];
  for (const m of html.matchAll(/class=["'][^"']*cp-tag[^"']*["'][^>]*>([\s\S]*?)<\/span>/gi)) {
    const tag = stripTags(m[1]);
    if (tag && !builtWith.includes(tag)) builtWith.push(tag);
  }

  const teamMembers: string[] = [];
  for (const m of html.matchAll(/class=["'][^"']*user-profile-link[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const name = stripTags(m[1]);
    if (name && !teamMembers.includes(name)) teamMembers.push(name);
  }

  let codeRepoUrl: string | null = null;
  let demoVideoUrl: string | null = null;

  for (const m of html.matchAll(/href=["'](https?:\/\/[^"']+)["']/gi)) {
    const href = m[1];
    if (
      !codeRepoUrl &&
      (href.includes("github.com/") || href.includes("gitlab.com/")) &&
      !href.includes("github.com/devpost")
    ) {
      codeRepoUrl = href;
    } else if (
      !demoVideoUrl &&
      (href.includes("youtube.com/watch") ||
        href.includes("youtu.be/") ||
        href.includes("vimeo.com/"))
    ) {
      demoVideoUrl = href;
    }
  }

  const photoUrls: string[] = [];
  const ogImg = html.match(
    /<meta[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i
  );
  if (ogImg?.[1] && ogImg[1].startsWith("http")) {
    photoUrls.push(ogImg[1]);
  }

  const detailsMatch = html.match(
    /<div[^>]*id=["']app-details-left["'][^>]*>([\s\S]*?)<\/div>\s*<\/div>/i
  );
  const markdownBlurb = detailsMatch
    ? stripTags(detailsMatch[1]).slice(0, 10000)
    : tagline;

  return {
    projectTitle: projectTitle.slice(0, 120),
    tagline,
    teamName: teamMembers[0] ? `${teamMembers[0]}'s Team` : "Devpost Team",
    teamMembers: teamMembers.slice(0, 10),
    builtWith: builtWith.slice(0, 20),
    contactEmail: "imported@devpost.local",
    codeRepoUrl,
    demoVideoUrl,
    photoUrls: photoUrls.slice(0, 5),
    markdownBlurb: markdownBlurb || null,
    platformSelected: null,
  };
}

/**
 * RFC-4180 CSV parser supporting quoted fields and embedded newlines.
 */
function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        currentRow.push(currentField);
        currentField = "";
      } else if (ch === "\r" && next === "\n") {
        currentRow.push(currentField);
        rows.push(currentRow);
        currentRow = [];
        currentField = "";
        i++;
      } else if (ch === "\n") {
        currentRow.push(currentField);
        rows.push(currentRow);
        currentRow = [];
        currentField = "";
      } else {
        currentField += ch;
      }
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }
  return rows.filter((r) => r.some((cell) => cell.trim().length > 0));
}

function pickCol(
  rowObj: Record<string, string>,
  candidates: string[]
): string {
  for (const key of Object.keys(rowObj)) {
    const norm = key.trim().toLowerCase();
    if (candidates.some((c) => norm === c || norm.includes(c))) {
      const val = rowObj[key]?.trim();
      if (val) return val;
    }
  }
  return "";
}

function validHttpOrNull(val: string): string | null {
  if (!val) return null;
  try {
    const u = new URL(val.trim());
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

function extractUrls(val: string): string[] {
  if (!val) return [];
  const matches = val.match(/https?:\/\/[^\s,;'"<>]+/gi) ?? [];
  const unique: string[] = [];
  for (const m of matches) {
    const valid = validHttpOrNull(m);
    if (valid && !unique.includes(valid)) unique.push(valid);
  }
  return unique;
}

export function parseDevpostCsv(csvText: string): ImportedDevpostDraft[] {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) return [];

  const headers = rows[0].map((h) => h.replace(/^"+|"+$/g, "").trim());
  const drafts: ImportedDevpostDraft[] = [];

  for (const row of rows.slice(1)) {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = row[idx] ?? "";
    });

    const projectTitle = pickCol(obj, [
      "project title",
      "submission title",
      "title",
      "project name",
    ]);
    if (!projectTitle) continue;

    const rawAbout = pickCol(obj, [
      "about the project",
      "about",
      "description",
      "write-up",
      "story",
    ])
      .replace(/\u2028|\u2029/g, "\n")
      .trim();

    const firstLine = rawAbout
      .split(/\n+/)
      .map((l) => l.trim())
      .find((l) => l.length > 10 && !l.toLowerCase().startsWith("project overview"));

    const tagline =
      pickCol(obj, ["tagline", "elevator pitch", "short description"]) ||
      (firstLine ? firstLine.slice(0, 200) : projectTitle);

    const rawMembers = pickCol(obj, [
      "team members",
      "submitter",
      "creator",
      "members",
    ]);
    const teamMembers = rawMembers
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 10);

    const teamName =
      pickCol(obj, ["team name", "team"]) ||
      (teamMembers[0] ? `${teamMembers[0]}'s Team` : `${projectTitle} Team`);

    const builtWith = pickCol(obj, ["built with", "technologies", "tags"])
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 20);

    const contactEmail =
      pickCol(obj, ["submitter email", "email", "contact email"]) ||
      "imported@devpost.local";

    const tryOutUrls = extractUrls(
      pickCol(obj, ["try it out", "try it", "links"])
    );
    const repoFromCol = validHttpOrNull(
      pickCol(obj, ["github", "repository", "repo", "code"])
    );
    const codeRepoUrl =
      repoFromCol ||
      tryOutUrls.find(
        (u) => u.includes("github.com/") || u.includes("gitlab.com/")
      ) ||
      null;

    const demoVideoUrl = validHttpOrNull(
      pickCol(obj, ["video demo link", "video", "demo video"])
    );
    const photoUrls = extractUrls(
      pickCol(obj, ["image gallery urls", "image", "photos", "screenshots"])
    ).slice(0, 8);

    const markdownBlurb = rawAbout ? rawAbout.slice(0, 12000) : null;
    const platformSelected =
      pickCol(obj, ["opt-in prizes", "platform", "track", "category"]) || null;

    drafts.push({
      projectTitle: projectTitle.slice(0, 120),
      tagline: tagline.slice(0, 200),
      teamName: teamName.slice(0, 80),
      teamMembers,
      builtWith,
      contactEmail,
      codeRepoUrl,
      demoVideoUrl,
      photoUrls,
      markdownBlurb,
      platformSelected,
    });
  }

  return drafts;
}
