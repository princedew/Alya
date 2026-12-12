import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  AUTH_JWT_SECRET: z.string().min(32),
  AUTH_REFRESH_JWT_SECRET: z.string().min(32),
  OAUTH_BRIDGE_SECRET: z.string().min(32).optional(),
  LIVEKIT_URL: z.url().optional(),
  LIVEKIT_API_KEY: z.string().min(1).optional(),
  LIVEKIT_API_SECRET: z.string().min(1).optional(),
  ORCHESTRATOR_GRPC_ADDRESS: z.string().default("localhost:50051"),
  ORCHESTRATOR_SERVER_TOKEN: z.string().min(32),
  ORCHESTRATOR_GRPC_CA_FILE: z.string().optional(),
  SERVER_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
}).refine((env) => env.AUTH_JWT_SECRET !== env.AUTH_REFRESH_JWT_SECRET, {
  message: "Access and refresh JWT secrets must differ",
  path: ["AUTH_REFRESH_JWT_SECRET"],
});

export const config = envSchema.parse(process.env);
