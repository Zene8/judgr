import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import {
  createSessionToken,
  getJudgePasscode,
  getOrganizerPasscode,
  getSessionCookieName,
  getSessionUser,
  hashPassword,
  judgeCodeKey,
  normalizeJudgeCode,
  timingSafeEqualStr,
  verifyPassword,
} from "@/lib/security";
import {
  acceptOrganizerInvite,
  createUserAccount,
  findUserByEmail,
  getHackathonById,
  listHackathons,
} from "@/lib/store";
import type { SessionUser } from "@/lib/types";
import { privacyConfigurationReady } from "@/lib/privacy-config";

const registerSchema = z.object({
  mode: z.literal("register"),
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(150),
  password: z.string().min(8).max(120),
  role: z.enum(["organizer", "participant"]),
  inviteCode: z.string().trim().max(64).optional(),
});

const emailLoginSchema = z.object({
  mode: z.literal("login"),
  email: z.string().trim().email().max(150),
  password: z.string().min(1).max(120),
  inviteCode: z.string().trim().max(64).optional(),
});

const passcodeLoginSchema = z.object({
  role: z.enum(["organizer", "judge"]),
  passcode: z.string().min(1).max(200),
  eventId: z.string().trim().max(120).optional(),
});

function attachSessionCookie(res: NextResponse, user: SessionUser) {
  const token = createSessionToken(user);
  res.cookies.set(getSessionCookieName(), token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24,
  });
  return res;
}

export async function GET() {
  const user = await getSessionUser();
  return NextResponse.json({
    role: user?.role ?? "public",
    user: user && { ...user, judgeKey: undefined },
  });
}

export async function POST(request: Request) {
  const ip = getClientIp(request);
  const rl = checkRateLimit(`auth:${ip}`, 20, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many authentication attempts. Please wait a minute." },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  // 1. Account Registration
  const regParsed = registerSchema.safeParse(body);
  if (regParsed.success) {
    if (!privacyConfigurationReady()) {
      return NextResponse.json({ error: "Registration is unavailable until the organizer completes privacy configuration." }, { status: 503 });
    }
    const existing = await findUserByEmail(regParsed.data.email);
    if (existing) {
      return NextResponse.json(
        { error: "An account with this email already exists." },
        { status: 409 }
      );
    }
    const accountId = `usr-${crypto.randomUUID()}`;
    const assignedRole = regParsed.data.role;
    if (regParsed.data.inviteCode && assignedRole === "organizer") {
      const accepted = await acceptOrganizerInvite(
        regParsed.data.inviteCode,
        regParsed.data.email,
        accountId
      );
      if (!accepted) {
        return NextResponse.json({ error: "Invalid organizer invitation." }, { status: 403 });
      }
    }
    const account = await createUserAccount({
      id: accountId,
      name: regParsed.data.name,
      email: regParsed.data.email.toLowerCase(),
      role: assignedRole,
      passwordHash: hashPassword(regParsed.data.password),
      createdAt: new Date().toISOString(),
    });
    if (!account) {
      return NextResponse.json(
        { error: "An account with this email already exists." },
        { status: 409 }
      );
    }
    const sessionUser: SessionUser = {
      id: account.id,
      name: account.name,
      email: account.email,
      role: account.role,
    };
    return attachSessionCookie(
      NextResponse.json({ role: account.role, user: sessionUser }, { status: 201 }),
      sessionUser
    );
  }

  // 2. Email + Password Login
  const loginParsed = emailLoginSchema.safeParse(body);
  if (loginParsed.success) {
    const account = await findUserByEmail(loginParsed.data.email);
    if (!account || !verifyPassword(loginParsed.data.password, account.passwordHash)) {
      return NextResponse.json(
        { error: "Invalid email or password" },
        { status: 401 }
      );
    }
    if (loginParsed.data.inviteCode && (
      account.role !== "organizer" ||
      !(await acceptOrganizerInvite(loginParsed.data.inviteCode, account.email, account.id))
    )) {
      return NextResponse.json({ error: "This invitation requires an organizer account with the invited email and an unused code." }, { status: 400 });
    }
    const sessionUser: SessionUser = {
      id: account.id,
      name: account.name,
      email: account.email,
      role: account.role,
    };
    return attachSessionCookie(
      NextResponse.json({ role: account.role, user: sessionUser }),
      sessionUser
    );
  }

  // 3. Organizer / Judge passcode login
  const passParsed = passcodeLoginSchema.safeParse(body);
  if (passParsed.success) {
    const { role, passcode, eventId } = passParsed.data;
    if (role === "judge") {
      // Per-event access code: find the event it belongs to.
      const candidates = eventId
        ? [await getHackathonById(eventId)]
        : (await listHackathons()).hackathons;
      const given = normalizeJudgeCode(passcode);
      const event = given.length >= 8
        ? candidates.find((h) => h?.judgeCode && timingSafeEqualStr(given, normalizeJudgeCode(h.judgeCode)))
        : undefined;
      if (event?.judgeCode) {
        const sessionUser: SessionUser = {
          id: `pass-judge-${crypto.randomUUID()}`,
          name: "Judge",
          email: "judge@judgr.local",
          role: "judge",
          eventId: event.id,
          judgeKey: judgeCodeKey(event.judgeCode),
        };
        const res = NextResponse.json({ role, user: sessionUser, eventId: event.id });
        res.cookies.set("judgr_event", event.id, { httpOnly: true, sameSite: "lax", path: "/", secure: process.env.NODE_ENV === "production" });
        return attachSessionCookie(res, sessionUser);
      }
    }
    const expected =
      role === "organizer" ? getOrganizerPasscode() : getJudgePasscode();
    if (!expected || !timingSafeEqualStr(passcode, expected)) {
      return NextResponse.json({ error: role === "judge" ? "Invalid judge access code" : "Invalid passcode" }, { status: 401 });
    }
    const sessionUser: SessionUser = {
      id: role === "judge" ? `pass-judge-${crypto.randomUUID()}` : `pass-${role}`,
      name: role === "organizer" ? "Organizer" : "Judge",
      email: `${role}@judgr.local`,
      role,
    };
    return attachSessionCookie(
      NextResponse.json({ role, user: sessionUser }),
      sessionUser
    );
  }

  return NextResponse.json({ error: "Invalid login payload" }, { status: 400 });
}

export async function DELETE() {
  const res = NextResponse.json({ role: "public", user: null });
  res.cookies.set(getSessionCookieName(), "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return res;
}
