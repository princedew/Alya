import { and, desc, eq } from "drizzle-orm";
import { conversationStarts, conversationStartFailures, pseudonymizeUserId, timeDatabaseOperation, withSpan } from "@voice-agent/monitoring";
import { config } from "../config.js";
import { companion, conversation } from "@voice-agent/db/schema";
import type { StartAgentJobResponse, GetJobStatusResponse } from "@voice-agent/grpc-contract";
import { HttpError } from "../errors.js";
import { cancelAgentJob, getAgentJobStatus, startAgentJob } from "../grpc/client.js";
import { createConversation, createLiveKitRoom, db, generateUserToken, getLiveKitConfig, getRooms, roomNameFor } from "../lib/conversation-resources.js";

const ConversationStatus = { active: "ACTIVE", completed: "COMPLETED", interrupted: "INTERRUPTED" } as const;
type Conversation = typeof conversation.$inferSelect;
type ConversationStart = { conversationId: string; roomName: string; livekitUrl: string; token: string; job: StartAgentJobResponse };
type ConversationStatusResult = { conversationStatus: Conversation["status"]; job: GetJobStatusResponse | null };

export async function getConversation(id: string, userId: string): Promise<Conversation> {
  const [record] = await timeDatabaseOperation("conversation.lookup", () => db.select().from(conversation)
    .where(and(eq(conversation.id, id), eq(conversation.userId, userId))).limit(1));
  if (!record) throw new HttpError(404, "Conversation not found");
  return record;
}

export async function listCompanions() {
  return db.select({ id: companion.id, name: companion.name, nature: companion.nature,
    communicationStyle: companion.communicationStyle }).from(companion).orderBy(companion.createdAt, companion.id);
}

export async function listConversations(userId: string, limit: number) {
  return db.select({ id: conversation.id, companionId: conversation.companionId,
    companionName: companion.name, status: conversation.status, startedAt: conversation.startedAt,
    summary: conversation.summary }).from(conversation)
    .innerJoin(companion, eq(conversation.companionId, companion.id))
    .where(eq(conversation.userId, userId))
    .orderBy(desc(conversation.startedAt), desc(conversation.id)).limit(limit);
}

export async function getConversationDetail(id: string, userId: string) {
  const [record] = await db.select({ id: conversation.id, companionId: conversation.companionId,
    companionName: companion.name, status: conversation.status, startedAt: conversation.startedAt,
    endedAt: conversation.endedAt, summary: conversation.summary }).from(conversation)
    .innerJoin(companion, eq(conversation.companionId, companion.id))
    .where(and(eq(conversation.id, id), eq(conversation.userId, userId))).limit(1);
  if (!record) throw new HttpError(404, "Conversation not found");
  return record;
}

export async function joinConversation(id: string, userId: string) {
  const record = await getConversation(id, userId);
  if (record.status !== ConversationStatus.active) throw new HttpError(409, "Conversation is no longer active");
  return { conversationId: id, roomName: roomNameFor(id), livekitUrl: getLiveKitConfig().url,
    token: await generateUserToken(id, userId) };
}

export async function startConversation(userId: string, companionId: string): Promise<ConversationStart> {
  return withSpan("conversation.create", async (span) => {
  span.setAttribute("enduser.id", pseudonymizeUserId(userId, config.AUTH_JWT_SECRET));
  const livekitUrl = getLiveKitConfig().url;
  const record = await createConversation(userId, companionId);
  span.setAttribute("conversation.id", record.id);
  let roomCreated = false;
  try {
    await createLiveKitRoom(record.id);
    roomCreated = true;
    const token = await generateUserToken(record.id, userId);
    const job = await startAgentJob({ conversationId: record.id, companionId, roomName: roomNameFor(record.id) });
    conversationStarts.inc();
    return { conversationId: record.id, roomName: roomNameFor(record.id), livekitUrl, token, job };
  } catch (error) {
    conversationStartFailures.inc();
    const cleanupErrors: unknown[] = [];
    try {
      await db.update(conversation).set({ status: ConversationStatus.interrupted, endedAt: new Date() })
        .where(eq(conversation.id, record.id));
    } catch (cleanupError) { cleanupErrors.push(cleanupError); }
    // StartAgentJob may have committed even when the unary deadline fired.
    try { await cancelAgentJob({ conversationId: record.id }); }
    catch (cleanupError) {
      // NOT_FOUND means the start never reached job creation.
      if (!(typeof cleanupError === "object" && cleanupError !== null && "code" in cleanupError && cleanupError.code === 5))
        cleanupErrors.push(cleanupError);
    }
    if (roomCreated) {
      try { await getRooms().deleteRoom(roomNameFor(record.id)); }
      catch (cleanupError) { cleanupErrors.push(cleanupError); }
    }
    if (cleanupErrors.length > 0) throw new AggregateError([error, ...cleanupErrors], "Conversation start and cleanup failed");
    throw error;
  }
  });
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
  await getRooms().deleteRoom(roomNameFor(id));
  const [updated] = await db.update(conversation).set({ status: ConversationStatus.completed, endedAt: new Date() })
    .where(and(eq(conversation.id, id), eq(conversation.userId, userId))).returning();
  if (!updated) throw new Error("Failed to end conversation");
  return updated;
}
