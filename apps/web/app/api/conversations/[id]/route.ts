import { validId, voiceApi } from "@/lib/voice-api";
type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: Context) {
  const { id } = await context.params;
  if (!validId(id)) return Response.json({ error: "Invalid conversation" }, { status: 400 });
  return voiceApi(request, `/conversations/${id}`);
}

export async function DELETE(request: Request, context: Context) {
  const { id } = await context.params;
  if (!validId(id)) return Response.json({ error: "Invalid conversation" }, { status: 400 });
  return voiceApi(request, `/conversations/${id}`, "DELETE");
}
