import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  ORCHESTRATOR_GRPC_ADDRESS: z.string().min(1).default("localhost:50051"),
  ORCHESTRATOR_WORKER_TOKEN: z.string().min(1),
  WORKER_ID: z.uuid(),
  WORKER_MAX_CONCURRENT_JOBS: z.coerce.number().int().min(1).max(10_000).default(1),
  LIVEKIT_URL: z.url(),
  LIVEKIT_API_KEY: z.string().min(1),
  LIVEKIT_API_SECRET: z.string().min(1),
  OPENAI_API_KEY: z.string().min(1),
  OPENAI_STT_MODEL: z.string().min(1).default("gpt-4o-mini-transcribe"),
  OPENAI_LLM_MODEL: z.string().min(1).default("gpt-4o-mini"),
  OPENAI_TTS_MODEL: z.string().min(1).default("gpt-4o-mini-tts"),
  OPENAI_TTS_VOICE: z.string().min(1).default("alloy"),
});

export const config = schema.parse(process.env);
