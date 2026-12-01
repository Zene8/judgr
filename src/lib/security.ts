import crypto from "node:crypto";
import { cookies } from "next/headers";
import { getHackathonById, getHackathonConfig, listHackathons } from "./store";
import type {
  HackathonConfig,
  PublicSubmission,
  SessionUser,
  Submission,
  UserRole,
} from "./types";

const COOKIE_NAME = "judgr_session";

function getAuthSecret(): string {
  if (process.env.NODE_ENV === "production" && !process.env.AUTH_SECRET) {
    throw new Error("AUTH_SECRET must be configured in production");
  }
  return process.env.AUTH_SECRET || "dev-only-insecure-secret-change-in-vercel";
}

export function getOrganizerPasscode(): string {
  if (process.env.NODE_ENV === "production" && !process.env.ORGANIZER_PASSCODE) return "";
  return process.env.ORGANIZER_PASSCODE || "organizer-demo";
}

/**
 * Global judge passcode. Development only: in production every judge uses the
 * access code of a single event, so one leaked code cannot open other events.
 */
export function getJudgePasscode(): string {
  if (process.env.NODE_ENV === "production") return "";
  return process.env.JUDGE_PASSCODE || "judge-demo";
}

export function generateJudgeCode(): string {
  // 12 chars from an unambiguous alphabet (~60 bits).
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(12);
  const raw = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8)}`;
}

export function normalizeJudgeCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function judgeCodeKey(code: string): string {
  return crypto.createHash("sha256").update(normalizeJudgeCode(code)).digest("hex").slice(0, 16);
}

/** True when this user may judge the given event. */
export function judgeCanAccess(
  user: SessionUser | null,
  event: Pick<HackathonConfig, "id" | "judgeCode"> | null | undefined
): boolean {
  if (user?.role !== "judge" || !event) return false;
  if (!user.eventId) return process.env.NODE_ENV !== "production";
  return user.eventId === event.id && !!event.judgeCode && !!user.judgeKey &&
    timingSafeEqualStr(user.judgeKey, judgeCodeKey(event.judgeCode));
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return timingSafeEqualStr(derived, hash);
}

function signPayload(payload: string): string {
  return crypto
    .createHmac("sha256", getAuthSecret())
    .update(payload)
    .digest("hex");
}

export function createSessionToken(user: SessionUser): string {
  const exp = Date.now() + 1000 * 60 * 60 * 24; // 24 hours
  const data = Buffer.from(
    JSON.stringify({ ...user, exp }),
    "utf8"
  ).toString("base64url");
  const sig = signPayload(data);
  return `${data}.${sig}`;
}

export function verifySessionToken(token: string | undefined): SessionUser | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  const expectedSig = signPayload(data);
  if (!timingSafeEqualStr(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(data, "base64url").toString("utf8")
    ) as SessionUser & { exp: number };
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return {
      id: parsed.id,
      name: parsed.name,
      email: parsed.email,
      role: parsed.role,
      ...(parsed.eventId ? { eventId: parsed.eventId, judgeKey: parsed.judgeKey } : {}),
    };
  } catch {
    return null;
  }
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;
  const user = verifySessionToken(token);
  return user?.id === "pass-organizer" ? null : user;
}

export async function getCurrentRole(): Promise<UserRole> {
  const user = await getSessionUser();
  return user?.role ?? "public";
}

export function getSessionCookieName(): string {
  return COOKIE_NAME;
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "***";
  const visible = local.slice(0, 2);
  return `${visible}***@${domain}`;
}

export function toPublicSubmission(
  sub: Submission,
  role: UserRole = "public"
): PublicSubmission {
  const { contactEmail, teamRoster, ownerId, demoRecordings, recusedIds, panelDecision, liveUrl, livePitch, organizerJudgeIds, humanScores, winnerAward, ...rest } =
    sub as Submission & { liveUrl?: unknown; livePitch?: unknown; winnerAward?: unknown };
  void demoRecordings; // Private recordings use their own panel access checks.
  void ownerId;
  void liveUrl;
  void livePitch;
  void winnerAward;
  const teamRosterPublic = teamRoster?.map((m) => ({
    name: m.name,
    ...(role === "organizer" && m.email ? { emailMasked: maskEmail(m.email) } : {}),
  }));

  if (role === "organizer") {
    return {
      ...rest,
      recusedIds, panelDecision, organizerJudgeIds,
      humanScores,
      contactEmailMasked: maskEmail(contactEmail),
      teamRosterPublic,
    };
  }
  return {
    ...rest,
    humanScores: humanScores.map(({ organizerJudgeId, ...score }) => {
      void organizerJudgeId;
      return score;
    }),
    teamRosterPublic,
  };
}

export async function canManageSubmission(sub: Submission): Promise<boolean> {
  const user = await getSessionUser();
  if (!user) return false;
  if (sub.ownerId === user.id) return true;
  if (user.role === "judge") return judgeCanAccess(user, await getHackathonById(sub.hackathonId));
  return canOrganizeEvent(sub.hackathonId);
}

export async function canRunSubmissionInterview(sub: Submission): Promise<boolean> {
  const user = await getSessionUser();
  return !!user && (sub.ownerId === user.id || await canOrganizeEvent(sub.hackathonId));
}

export async function canOrganizeEvent(eventId: string): Promise<boolean> {
  const user = await getSessionUser();
  if (user?.role !== "organizer") return false;
  return (await getHackathonById(eventId))?.organizerIds?.includes(user.id) === true;
}

export async function getRequestHackathon(scope?: "public") {
  const cookie = (await cookies()).get("judgr_event")?.value;
  const user = await getSessionUser();
  if (user?.role === "organizer" && scope !== "public") {
    const { hackathons } = await listHackathons();
    const owned = hackathons.filter((event) => event.organizerIds?.includes(user.id));
    return owned.find((event) => event.id === cookie) ?? owned[0] ?? null;
  }
  if (user?.role === "judge" && user.eventId && scope !== "public") {
    return getHackathonById(user.eventId);
  }
  return (cookie ? await getHackathonById(cookie) : null) ?? await getHackathonConfig();
}
