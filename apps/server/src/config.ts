import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  AUTH_JWT_SECRET: z.string().min(32),
  LIVEKIT_URL: z.url(),
  LIVEKIT_API_KEY: z.string().min(1),
  LIVEKIT_API_SECRET: z.string().min(1),
  ORCHESTRATOR_GRPC_ADDRESS: z.string().default("localhost:50051"),
  SERVER_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
});

export const config = envSchema.parse(process.env);
