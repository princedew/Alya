import { voiceApi } from "@/lib/voice-api";
export async function GET(request: Request) { return voiceApi(request, "/companions"); }
