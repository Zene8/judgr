import crypto from "node:crypto";
import { cookies } from "next/headers";
import { getHackathonById, getHackathonConfig, listHackathons } from "./store";
import type {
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

export function getJudgePasscode(): string {
  if (process.env.NODE_ENV === "production" && !process.env.JUDGE_PASSCODE) return "";
  return process.env.JUDGE_PASSCODE || "judge-demo";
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
  return !!user && (user.role === "judge" || sub.ownerId === user.id || await canOrganizeEvent(sub.hackathonId));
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
  return (cookie ? await getHackathonById(cookie) : null) ?? await getHackathonConfig();
}
