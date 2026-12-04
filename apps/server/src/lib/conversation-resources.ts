import { AccessToken, RoomServiceClient } from "livekit-server-sdk";
import { createDb } from "@voice-agent/db";
import { companion, conversation, users } from "@voice-agent/db/schema";
import { eq } from "drizzle-orm";
import { config } from "../config.js";
import { HttpError } from "../errors.js";

export const db = createDb(config.DATABASE_URL);
export const rooms = new RoomServiceClient(
  config.LIVEKIT_URL.replace(/^wss:/, "https:").replace(/^ws:/, "http:"),
  config.LIVEKIT_API_KEY,
  config.LIVEKIT_API_SECRET,
);

export function roomNameFor(id: string): string { return `conversation-${id}`; }

export async function createConversation(userId: string, companionId: string): Promise<typeof conversation.$inferSelect> {
  const [user] = await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).limit(1);
  if (!user) throw new HttpError(404, "User not found");
  const [selectedCompanion] = await db.select({ id: companion.id }).from(companion)
    .where(eq(companion.id, companionId)).limit(1);
  if (!selectedCompanion) throw new HttpError(404, "Companion not found");
  const [record] = await db.insert(conversation).values({ userId, companionId }).returning();
  if (!record) throw new Error("Failed to create conversation");
  return record;
}

export async function createLiveKitRoom(id: string): Promise<void> {
  await rooms.createRoom({ name: roomNameFor(id), emptyTimeout: 300 });
}

export async function generateUserToken(id: string, userId: string): Promise<string> {
  const token = new AccessToken(config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET, {
    identity: userId,
    ttl: "1h",
  });
  token.addGrant({ roomJoin: true, room: roomNameFor(id), canPublish: true, canSubscribe: true });
  return token.toJwt();
}
