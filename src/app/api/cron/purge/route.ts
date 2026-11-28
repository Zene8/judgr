import { NextResponse } from "next/server";
import { timingSafeEqualStr } from "@/lib/security";
import { purgeExpiredSubmissions } from "@/lib/store";
import { purgeAbandonedUploads } from "@/lib/uploads";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !timingSafeEqualStr(request.headers.get("authorization") ?? "", `Bearer ${secret}`)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const deleted = await purgeExpiredSubmissions();
  const abandonedUploads = await purgeAbandonedUploads();
  return NextResponse.json({ deleted, abandonedUploads }, { headers: { "Cache-Control": "no-store" } });
}
