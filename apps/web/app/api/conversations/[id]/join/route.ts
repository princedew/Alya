import { validId, voiceApi } from "@/lib/voice-api";
type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: Context) {
  const { id } = await context.params;
  if (!validId(id)) return Response.json({ error: "Invalid conversation" }, { status: 400 });
  return voiceApi(request, `/conversations/${id}/join`, "POST");
}
