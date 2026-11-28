// Shared by the browser and the server, so no Node imports here.

export type UploadKind = "code" | "video" | "presentation" | "photo" | "panelAudio";

// Vercel rejects request bodies over 4.5 MB, so files are sent in pieces.
export const UPLOAD_CHUNK_BYTES = 3 * 1024 * 1024;
export const MAX_PHOTOS = 8;

const MB = 1024 * 1024;

export const UPLOAD_RULES: Record<
  UploadKind,
  { label: string; maxBytes: number; types: Record<string, string> }
> = {
  panelAudio: { label: "Presentation audio", maxBytes: 32 * MB, types: { webm: "audio/webm", mp4: "audio/mp4" } },
  code: {
    label: "Code archive",
    maxBytes: 50 * MB,
    types: { zip: "application/zip" },
  },
  video: {
    label: "Demo video",
    maxBytes: 100 * MB,
    types: { mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime" },
  },
  presentation: {
    label: "Presentation",
    maxBytes: 25 * MB,
    types: {
      pdf: "application/pdf",
      ppt: "application/vnd.ms-powerpoint",
      pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      odp: "application/vnd.oasis.opendocument.presentation",
      key: "application/vnd.apple.keynote",
    },
  },
  photo: {
    label: "Photo",
    maxBytes: 5 * MB,
    // No SVG: it can carry script.
    types: {
      jpg: "image/jpeg",
      jpeg: "image/jpeg",
      png: "image/png",
      webp: "image/webp",
      gif: "image/gif",
    },
  },
};

const REF_PATTERN = /^\/api\/uploads\/(up-[a-f0-9]{32})$/;

export const uploadRef = (id: string) => `/api/uploads/${id}`;

export function uploadIdFromRef(value: string | null | undefined): string | null {
  return value?.match(REF_PATTERN)?.[1] ?? null;
}

export function fileExtension(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot + 1).toLowerCase();
}

export function acceptAttribute(kind: UploadKind): string {
  return Object.keys(UPLOAD_RULES[kind].types)
    .map((ext) => `.${ext}`)
    .join(",");
}

export const maxMegabytes = (kind: UploadKind) => UPLOAD_RULES[kind].maxBytes / MB;

export function checkUploadFile(
  kind: UploadKind,
  name: string,
  size: number
): string | null {
  const rule = UPLOAD_RULES[kind];
  if (!Object.hasOwn(rule.types, fileExtension(name))) {
    return `${rule.label} must be one of: ${acceptAttribute(kind).replace(/,/g, ", ")}`;
  }
  if (size <= 0) return `${name} is empty.`;
  if (size > rule.maxBytes) {
    return `${name} is too large. The ${rule.label.toLowerCase()} limit is ${maxMegabytes(kind)} MB.`;
  }
  return null;
}

export function parseGitHubRepo(
  value: string
): { owner: string; repo: string } | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) {
    return null;
  }
  if (url.hostname !== "github.com" && url.hostname !== "www.github.com") {
    return null;
  }
  const [owner, rawRepo] = url.pathname.split("/").filter(Boolean);
  const repo = rawRepo?.replace(/\.git$/, "");
  if (!owner || !repo) return null;
  if (!/^[A-Za-z0-9-]+$/.test(owner) || !/^[A-Za-z0-9._-]+$/.test(repo)) {
    return null;
  }
  return { owner, repo };
}
