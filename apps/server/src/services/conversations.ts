import { and, eq } from "drizzle-orm";
import { conversation } from "@voice-agent/db/schema";
import type { StartAgentJobResponse, GetJobStatusResponse } from "@voice-agent/grpc-contract";
import { config } from "../config.js";
import { HttpError } from "../errors.js";
import { cancelAgentJob, getAgentJobStatus, startAgentJob } from "../grpc/client.js";
import { createConversation, createLiveKitRoom, db, generateUserToken, roomNameFor, rooms } from "../lib/conversation-resources.js";

const ConversationStatus = { active: "ACTIVE", completed: "COMPLETED", interrupted: "INTERRUPTED" } as const;
type Conversation = typeof conversation.$inferSelect;
type ConversationStart = { conversationId: string; roomName: string; livekitUrl: string; token: string; job: StartAgentJobResponse };
type ConversationStatusResult = { conversationStatus: Conversation["status"]; job: GetJobStatusResponse | null };

export async function getConversation(id: string, userId: string): Promise<Conversation> {
  const [record] = await db.select().from(conversation)
    .where(and(eq(conversation.id, id), eq(conversation.userId, userId))).limit(1);
  if (!record) throw new HttpError(404, "Conversation not found");
  return record;
}

export async function startConversation(userId: string, companionId: string): Promise<ConversationStart> {
  const record = await createConversation(userId, companionId);
  let roomCreated = false;
  try {
    await createLiveKitRoom(record.id);
    roomCreated = true;
    const token = await generateUserToken(record.id, userId);
    const job = await startAgentJob({ conversationId: record.id, companionId, roomName: roomNameFor(record.id) });
    return { conversationId: record.id, roomName: roomNameFor(record.id), livekitUrl: config.LIVEKIT_URL, token, job };
  } catch (error) {
    const cleanupErrors: unknown[] = [];
    try {
      await db.update(conversation).set({ status: ConversationStatus.interrupted, endedAt: new Date() })
        .where(eq(conversation.id, record.id));
    } catch (cleanupError) { cleanupErrors.push(cleanupError); }
    if (roomCreated) {
      try { await rooms.deleteRoom(roomNameFor(record.id)); }
      catch (cleanupError) { cleanupErrors.push(cleanupError); }
    }
    if (cleanupErrors.length > 0) throw new AggregateError([error, ...cleanupErrors], "Conversation start and cleanup failed");
    throw error;
  }
}

export async function getConversationStatus(id: string, userId: string): Promise<ConversationStatusResult> {
  const record = await getConversation(id, userId);
  if (record.status !== ConversationStatus.active) return { conversationStatus: record.status, job: null };
  return { conversationStatus: record.status, job: await getAgentJobStatus({ conversationId: id }) };
}

export async function endConversation(id: string, userId: string): Promise<Conversation> {
  const record = await getConversation(id, userId);
  if (record.status !== ConversationStatus.active) return record;
  await cancelAgentJob({ conversationId: id });
  await rooms.deleteRoom(roomNameFor(id));
  const [updated] = await db.update(conversation).set({ status: ConversationStatus.completed, endedAt: new Date() })
    .where(and(eq(conversation.id, id), eq(conversation.userId, userId))).returning();
  if (!updated) throw new Error("Failed to end conversation");
  return updated;
}
