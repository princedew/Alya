import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  ORCHESTRATOR_GRPC_ADDRESS: z.string().min(1).default("localhost:50051"),
  ORCHESTRATOR_GRPC_CA_FILE: z.string().optional(),
  ORCHESTRATOR_WORKER_TOKEN: z.string().min(32),
  WORKER_ID: z.uuid(),
  WORKER_MAX_CONCURRENT_JOBS: z.coerce.number().int().min(1).max(10_000).default(1),
  WORKER_REPORTS_FILE: z.string().optional(),
  LIVEKIT_URL: z.url(),
  LIVEKIT_API_KEY: z.string().min(1),
  LIVEKIT_API_SECRET: z.string().min(1),
  GOOGLE_API_KEY: z.string().min(1),
  GEMINI_LLM_MODEL: z.string().min(1).default("gemini-3.5-flash-lite"),
  GEMINI_STT_MODEL: z.string().min(1).default("gemini-3.5-transcribe-live"),
  GEMINI_TTS_MODEL: z.string().min(1).default("gemini-3.1-flash-tts-preview"),
  GEMINI_TTS_VOICE: z.string().min(1).default("Kore"),
});

export const config = schema.parse(process.env);
