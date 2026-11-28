import { NextResponse } from "next/server";
import { z } from "zod";
import { createSessionToken, getSessionCookieName, getSessionUser } from "@/lib/security";
import { renameAccount } from "@/lib/store";

export async function PATCH(request: Request) {
  const user = await getSessionUser();
  if (!user || user.id.startsWith("pass-") || request.headers.get("sec-fetch-site") === "cross-site") {
    return NextResponse.json({ error: "Sign in with your account first." }, { status: 403 });
  }
  const parsed = z.object({ name: z.string().trim().min(2).max(80) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter a name of 2 to 80 characters." }, { status: 400 });
  const { name } = parsed.data;
  if (!(await renameAccount(user.id, name))) return NextResponse.json({ error: "Account not found." }, { status: 404 });
  const response = NextResponse.json({ name }, { headers: { "Cache-Control": "no-store" } });
  response.cookies.set(getSessionCookieName(), createSessionToken({ ...user, name }), {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 86400,
  });
  return response;
}
