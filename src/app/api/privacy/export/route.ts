import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/security";
import { listOwnedSubmissions } from "@/lib/store";

export async function GET() {
  const user = await getSessionUser();
  if (!user || user.id.startsWith("pass-")) {
    return NextResponse.json({ error: "Sign in with your account first." }, { status: 401 });
  }
  const submissions = (await listOwnedSubmissions(user.id)).map((sub) => ({
    id: sub.id,
    hackathonId: sub.hackathonId,
    title: sub.projectTitle,
    contactEmail: sub.contactEmail,
    codeRepoUrl: sub.codeRepoUrl,
    demoVideoUrl: sub.demoVideoUrl,
    presentationUrl: sub.presentationUrl,
    photoUrls: sub.photoUrls,
    createdAt: sub.createdAt,
    publicDisplay: sub.publicDisplay === true,
    retainAfterEvent: sub.retainAfterEvent === true,
    finalScore: sub.finalBlendedScore,
  }));
  return NextResponse.json({ account: user, submissions }, {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Disposition": 'attachment; filename="judgr-account-data.json"',
    },
  });
}
