import { neon, neonConfig, Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { drizzle as drizzlePool } from "drizzle-orm/neon-serverless";

export function createDb(databaseUrl: string) {
  return drizzle({ client: neon(databaseUrl) });
}

// Neon HTTP cannot run interactive transactions. The orchestrator uses a
// WebSocket pool for state transitions that must commit with capacity changes.
export function createTransactionalDb(databaseUrl: string) {
  neonConfig.webSocketConstructor = WebSocket;
  const pool = new Pool({ connectionString: databaseUrl });
  return { db: drizzlePool({ client: pool }), pool };
}
