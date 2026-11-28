import { NextResponse } from "next/server";
import { getHackathonById } from "@/lib/store";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const id = url.searchParams.get("event");
  if (!id || !(await getHackathonById(id))) {
    return NextResponse.json({ error: "Hackathon not found" }, { status: 404 });
  }
  const nextParam = url.searchParams.get("next");
  const safeNext =
    nextParam && nextParam.startsWith("/") && !nextParam.startsWith("//")
      ? nextParam
      : "/";
  const response = NextResponse.redirect(new URL(safeNext, url));
  response.cookies.set("judgr_event", id, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
  });
  return response;
}
