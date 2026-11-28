import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentRole } from "@/lib/security";
import { buildHeuristicDraft, normalizeDraft } from "@/lib/autosetup";

const autoSetupSchema = z.object({
  promptText: z
    .string()
    .trim()
    .min(10, "Please enter at least 10 characters describing your hackathon.")
    .max(50000, "Hackathon description must be 50,000 characters or fewer."),
});

export async function POST(request: Request) {
  const role = await getCurrentRole();
  if (role !== "organizer") {
    return NextResponse.json(
      { error: "Organizer authentication required" },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = autoSetupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ||
          "Please enter between 10 and 50,000 characters describing your hackathon.",
      },
      { status: 400 }
    );
  }

  const promptText = parsed.data.promptText;
  const geminiKey = process.env.GEMINI_API_KEY;
  const geminiModel = process.env.GEMINI_MODEL_FAST || "gemini-3.5-flash-lite";

  if (geminiKey) {
    try {
      const systemPrompt = `You are a hackathon architect. Convert the organizer's plain-text brief into a COMPLETE hackathon configuration as JSON. The current time is ${new Date().toISOString()}.
Fill in every key. Use what the brief states; where it is silent, write sensible values that fit the event.
Return valid JSON matching this exact shape:
{
  "title": string (max 120),
  "tagline": string (max 200),
  "description": string (max 4000),
  "prizesSummary": string (max 1000),
  "rulesSummary": string (max 2000),
  "endsAt": ISO 8601 UTC datetime ending in "Z", or null if the brief gives no end date,
  "judgingMode": "ai_only" | "ai_co_judge" | "ai_plus_human" | "human_only",
  "requiredJudgesPerProject": integer (0-20),
  "aiWeightPercent": integer (0-100),
  "globalAiPrompt": string (max 2000, instructions for the AI judge),
  "requirements": {
    "codeRepo": "required" | "optional" | "disabled",
    "demoVideo": "required" | "optional" | "disabled",
    "markdownBlurb": "required" | "optional" | "disabled",
    "presentation": "required" | "optional" | "disabled",
    "photos": "required" | "optional" | "disabled",
    "standardInfo": "required" | "optional" | "disabled"
  },
  "platformConfig": { "enabled": boolean, "required": boolean, "label": string, "options": string[] (1-20) },
  "aiCapabilities": { "codeScanning": boolean, "markdownScanning": boolean, "photoAnalysis": boolean, "videoAnalysis": boolean, "presentationAnalysis": boolean, "qaInterview": boolean },
  "customFields": [ { "label": string, "type": "short_text"|"long_text"|"number"|"url"|"select"|"checkbox", "required": boolean, "placeholder": string, "options": string[] (select only) } ],
  "criteria": [ { "name": string, "description": string (max 400), "weight": integer, "aiPromptGuidance": string (max 500) } ] (1-10 items),
  "challenges": [ { "name": string (max 80), "description": string (max 1000), "prize": string (max 200), "criteria": [ same shape as criteria ] } ] (0-10 items)
}
Rules:
- "criteria" is the overall rubric. Its weights MUST sum to 100.
- "challenges" are opt-in tracks, such as sponsor prizes or themed categories. Include every one the brief mentions, and use [] if it mentions none. Give each its own rubric whose weights sum to 100.
- Do not invent prize money, sponsors, or dates that the brief does not mention.`;

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel)}:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [{ role: "user", parts: [{ text: promptText }] }],
            generationConfig: {
              temperature: 0.2,
              responseMimeType: "application/json",
            },
          }),
        }
      );
      clearTimeout(timeout);

      if (res.ok) {
        const data = (await res.json()) as {
          candidates?: { content?: { parts?: { text?: string }[] } }[];
        };
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) {
          const draft = normalizeDraft(
            JSON.parse(text),
            buildHeuristicDraft(promptText)
          );
          return NextResponse.json({ draft, provider: "gemini" });
        }
      }
    } catch {
      // Fall back to heuristic
    }
  }

  return NextResponse.json({
    draft: buildHeuristicDraft(promptText),
    provider: "heuristic",
  });
}
