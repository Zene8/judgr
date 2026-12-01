import { NextResponse } from "next/server";
import { canOrganizeEvent, generateJudgeCode, getRequestHackathon } from "@/lib/security";
import { getHackathonById, setJudgeCode } from "@/lib/store";

/** Create or rotate the event's judge access code. Rotating signs out every judge using the old code. */
export async function POST(request: Request) {
  const eventId = new URL(request.url).searchParams.get("event");
  const event = eventId ? await getHackathonById(eventId) : await getRequestHackathon();
  if (!event || !(await canOrganizeEvent(event.id))) {
    return NextResponse.json({ error: "Organizer authentication required" }, { status: 403 });
  }
  const updated = await setJudgeCode(event.id, generateJudgeCode());
  if (!updated) return NextResponse.json({ error: "Hackathon not found" }, { status: 404 });
  return NextResponse.json({ judgeCode: updated.judgeCode });
}
