import { validId, voiceApi } from "@/lib/voice-api";

export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get("limit") ?? "20";
  const limit = Number(raw);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100)
    return Response.json({ error: "Limit must be between 1 and 100" }, { status: 400 });
  return voiceApi(request, `/conversations?limit=${limit}`);
}

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  const companionId = body && typeof body === "object" && "companionId" in body ? body.companionId : null;
  if (typeof companionId !== "string" || !validId(companionId))
    return Response.json({ error: "Choose a companion first" }, { status: 400 });
  return voiceApi(request, "/conversations", "POST", { companionId });
}
