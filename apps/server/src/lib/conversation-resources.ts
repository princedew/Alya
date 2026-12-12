import { AccessToken, RoomServiceClient } from "livekit-server-sdk";
import { timeDatabaseOperation } from "@voice-agent/monitoring";
import { createDb } from "@voice-agent/db";
import { companion, conversation, users } from "@voice-agent/db/schema";
import { eq } from "drizzle-orm";
import { config } from "../config.js";
import { HttpError } from "../errors.js";

export const db = createDb(config.DATABASE_URL);
let rooms: RoomServiceClient | undefined;

export function getLiveKitConfig() {
  const { LIVEKIT_URL: url, LIVEKIT_API_KEY: apiKey, LIVEKIT_API_SECRET: apiSecret } = config;
  if (!url || !apiKey || !apiSecret)
    throw new HttpError(503, "LiveKit is not configured. Add its URL and API credentials to start voice conversations.");
  return { url, apiKey, apiSecret };
}

export function getRooms(): RoomServiceClient {
  const { url, apiKey, apiSecret } = getLiveKitConfig();
  return rooms ??= new RoomServiceClient(
    url.replace(/^wss:/, "https:").replace(/^ws:/, "http:"), apiKey, apiSecret,
  );
}

export function roomNameFor(id: string): string { return `conversation-${id}`; }

export async function createConversation(userId: string, companionId: string): Promise<typeof conversation.$inferSelect> {
  const [user] = await timeDatabaseOperation("conversation.user_lookup", () => db.select({ id: users.id }).from(users).where(eq(users.id, userId)).limit(1));
  if (!user) throw new HttpError(404, "User not found");
  const [selectedCompanion] = await timeDatabaseOperation("conversation.companion_lookup", () => db.select({ id: companion.id }).from(companion)
    .where(eq(companion.id, companionId)).limit(1));
  if (!selectedCompanion) throw new HttpError(404, "Companion not found");
  const [record] = await timeDatabaseOperation("conversation.insert", () => db.insert(conversation).values({ userId, companionId }).returning());
  if (!record) throw new Error("Failed to create conversation");
  return record;
}

export async function createLiveKitRoom(id: string): Promise<void> {
  await getRooms().createRoom({ name: roomNameFor(id), emptyTimeout: 300 });
}

export async function generateUserToken(id: string, userId: string): Promise<string> {
  const { apiKey, apiSecret } = getLiveKitConfig();
  const token = new AccessToken(apiKey, apiSecret, {
    identity: userId,
    ttl: "1h",
  });
  token.addGrant({ roomJoin: true, room: roomNameFor(id), canPublish: true, canSubscribe: true });
  return token.toJwt();
}
