import { NextResponse } from "next/server";
import { privacyConfigurationReady } from "@/lib/privacy-config";
import { pingStore } from "@/lib/store";

export async function GET() {
  let store: string;
  try {
    store = await pingStore();
  } catch (error) {
    console.error("Health check: database unreachable", error);
    return NextResponse.json({ ok: false, service: "judgr", store: "unreachable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  const productionReady = process.env.NODE_ENV !== "production" || (store === "postgres" && privacyConfigurationReady());
  return NextResponse.json({
    ok: productionReady,
    store,
    productionReady,
    service: "judgr",
    postgresConfigured: Boolean(process.env.DATABASE_URL),
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    openaiConfigured: Boolean(process.env.OPENAI_API_KEY),
    elevenlabsConfigured: false,
    timestamp: new Date().toISOString(),
  }, { status: productionReady ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
