import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { createDb } from "@voice-agent/db";
import { agentJob, conversation, orchestrator, worker } from "@voice-agent/db/schema";
import type { OrchestratorMessage, WorkerMessage } from "@voice-agent/grpc-contract";

const databaseUrl = process.env.DATABASE_URL;
const workerToken = process.env.ORCHESTRATOR_WORKER_TOKEN;
if (!databaseUrl) throw new Error("DATABASE_URL is required");
if (!workerToken) throw new Error("ORCHESTRATOR_WORKER_TOKEN is required");
export const db = createDb(databaseUrl);
export const orchestratorId = process.env.ORCHESTRATOR_ID ?? randomUUID();
const connections = new Map<string, { send: (message: OrchestratorMessage) => void; close: () => void }>();
const leaseMs = 30_000;
type Job = typeof agentJob.$inferSelect;

export async function initialize() {
  await db.insert(orchestrator).values({ id: orchestratorId }).onConflictDoNothing();
}

export function authenticateWorker(message: WorkerMessage) {
  return message.token === workerToken && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(message.workerId)
    && Number.isInteger(message.maxConcurrentJobs) && (message.maxConcurrentJobs ?? 0) > 0
    && (message.maxConcurrentJobs ?? 0) <= 10_000;
}

export async function registerWorker(message: WorkerMessage, send: (message: OrchestratorMessage) => void, close: () => void, ip: string) {
  const previous = connections.get(message.workerId);
  previous?.close();
  connections.set(message.workerId, { send, close });
  await db.insert(worker).values({ id: message.workerId, orchestratorId, ip, status: "IDLE", lastHeartbeat: new Date(), maxConcurrentJobs: message.maxConcurrentJobs! })
    .onConflictDoUpdate({ target: worker.id, set: { orchestratorId, ip, status: "IDLE", lastHeartbeat: new Date(), maxConcurrentJobs: message.maxConcurrentJobs! } });
  await reconcileWorkerJobs(message.workerId, message.activeJobIds ?? []);
  const active = await db.select().from(agentJob).where(and(eq(agentJob.workerId, message.workerId),
    sql`(${agentJob.status} in ('ASSIGNED', 'STARTING', 'READY') or (${agentJob.status} = 'CANCELLED' and ${agentJob.leaseExpiresAt} is not null))`));
  await db.update(worker).set({ activeJobs: active.length, status: active.length ? "BUSY" : "IDLE" }).where(eq(worker.id, message.workerId));
  send({ type: "REGISTERED" });
}

export async function disconnectWorker(workerId: string, send: (message: OrchestratorMessage) => void) {
  if (connections.get(workerId)?.send !== send) return;
  connections.delete(workerId);
  await db.update(worker).set({ status: "OFFLINE" }).where(eq(worker.id, workerId));
}

export async function updateWorkerHeartbeat(workerId: string, message: WorkerMessage) {
  await db.update(worker).set({ lastHeartbeat: new Date(), cpuUsage: message.cpuUsage, ramUsage: message.ramUsage })
    .where(eq(worker.id, workerId));
  await db.update(agentJob).set({ leaseExpiresAt: new Date(Date.now() + leaseMs) })
    .where(and(eq(agentJob.workerId, workerId), inArray(agentJob.status, ["ASSIGNED", "STARTING", "READY"])));
}

export async function findAvailableWorker() {
  const rows = await db.select().from(worker).where(and(eq(worker.orchestratorId, orchestratorId),
    inArray(worker.status, ["IDLE", "BUSY"]), sql`${worker.activeJobs} < ${worker.maxConcurrentJobs}`,
    sql`${worker.lastHeartbeat} > now() - interval '15 seconds'`)).orderBy(worker.activeJobs).limit(20);
  return rows.find((row) => connections.has(row.id));
}

export async function reserveWorkerCapacity(workerId: string) {
  const [reserved] = await db.update(worker).set({ activeJobs: sql`${worker.activeJobs} + 1`, status: "BUSY" })
    .where(and(eq(worker.id, workerId), sql`${worker.activeJobs} < ${worker.maxConcurrentJobs}`,
      inArray(worker.status, ["IDLE", "BUSY"]))).returning();
  return !!reserved;
}

export async function releaseWorkerCapacity(workerId: string) { await releaseCapacity(workerId); }

async function releaseCapacity(workerId: string | null) {
  if (!workerId) return;
  await db.update(worker).set({ activeJobs: sql`greatest(${worker.activeJobs} - 1, 0)`,
    status: sql`case when ${worker.status} = 'OFFLINE' then 'OFFLINE'::worker_status when ${worker.activeJobs} <= 1 then 'IDLE'::worker_status else 'BUSY'::worker_status end` })
    .where(eq(worker.id, workerId));
}

export async function createAgentJob(conversationId: string, roomName: string, companionId: string) {
  const [job] = await db.insert(agentJob).values({ conversationId, roomName, companionId, status: "PENDING" })
    .onConflictDoNothing().returning();
  if (job) return { job, created: true };
  const existing = await getJob(conversationId);
  if (!existing) throw new Error("Could not create agent job");
  return { job: existing, created: false };
}

export async function dispatchJobToWorker(job: Job, workerId: string) {
  const connection = connections.get(workerId);
  if (!connection) { await releaseCapacity(workerId); return false; }
  const [assigned] = await db.update(agentJob).set({ workerId, status: "ASSIGNED", leaseExpiresAt: new Date(Date.now() + leaseMs) })
    .where(and(eq(agentJob.id, job.id), eq(agentJob.status, "PENDING"))).returning();
  if (!assigned) { await releaseCapacity(workerId); return false; }
  try {
    connection.send({ type: "DISPATCH", jobId: job.id, conversationId: job.conversationId,
      roomName: job.roomName, companionId: job.companionId });
    await db.update(conversation).set({ workerId, orchestratorId }).where(eq(conversation.id, job.conversationId));
    return true;
  } catch (error) {
    await failAgentJob(job.id, String(error));
    return false;
  }
}

export async function getJob(conversationId: string) {
  const [job] = await db.select().from(agentJob).where(eq(agentJob.conversationId, conversationId)).limit(1);
  return job;
}

async function transition(jobId: string, from: Job["status"][], to: Job["status"], error?: string) {
  const [job] = await db.update(agentJob).set({ status: to, error: error ?? null,
    leaseExpiresAt: to === "COMPLETED" || to === "FAILED" ? null : new Date(Date.now() + leaseMs) })
    .where(and(eq(agentJob.id, jobId), inArray(agentJob.status, from))).returning();
  if (job && (to === "COMPLETED" || to === "FAILED")) await releaseCapacity(job.workerId);
  return job;
}

export const handleJobAccepted = (jobId: string) => transition(jobId, ["ASSIGNED"], "STARTING");
export const handleJobRejected = (jobId: string, error?: string) => transition(jobId, ["ASSIGNED"], "FAILED", error ?? "Worker rejected job");
export const handleSessionReady = (jobId: string) => transition(jobId, ["STARTING"], "READY");
export const completeAgentJob = (jobId: string) => transition(jobId, ["STARTING", "READY"], "COMPLETED");
export const failAgentJob = (jobId: string, error: string) => transition(jobId, ["PENDING", "ASSIGNED", "STARTING", "READY"], "FAILED", error);

export async function cancelAgentJob(conversationId: string) {
  const job = await getJob(conversationId);
  if (!job) return null;
  const changed = await transition(job.id, ["PENDING", "ASSIGNED", "STARTING", "READY"], "CANCELLED");
  if (changed?.workerId) connections.get(changed.workerId)?.send({ type: "CANCEL", jobId: changed.id });
  else if (changed) await db.update(agentJob).set({ leaseExpiresAt: null }).where(eq(agentJob.id, changed.id));
  return changed ?? getJob(conversationId);
}

async function acknowledgeCancellation(jobId: string, workerId: string) {
  const [job] = await db.update(agentJob).set({ leaseExpiresAt: null })
    .where(and(eq(agentJob.id, jobId), eq(agentJob.workerId, workerId), eq(agentJob.status, "CANCELLED"),
      isNotNull(agentJob.leaseExpiresAt))).returning();
  if (job) await releaseCapacity(workerId);
}

export async function handleWorkerMessage(workerId: string, message: WorkerMessage) {
  if (message.type === "HEARTBEAT") { await updateWorkerHeartbeat(workerId, message); return; }
  if (!message.jobId) return;
  const [job] = await db.select().from(agentJob).where(and(eq(agentJob.id, message.jobId), eq(agentJob.workerId, workerId))).limit(1);
  if (!job) return;
  switch (message.type) {
    case "ACCEPTED": await handleJobAccepted(job.id); break;
    case "REJECTED": await handleJobRejected(job.id, message.error); break;
    case "READY": await handleSessionReady(job.id); break;
    case "COMPLETED": await completeAgentJob(job.id); break;
    case "FAILED": await failAgentJob(job.id, message.error ?? "Worker reported failure"); break;
    case "CANCELLED": await acknowledgeCancellation(job.id, workerId); break;
  }
}

export async function reconcileWorkerJobs(workerId: string, activeJobIds: string[]) {
  const jobs = await db.select().from(agentJob).where(and(eq(agentJob.workerId, workerId),
    inArray(agentJob.status, ["ASSIGNED", "STARTING", "READY"])));
  for (const job of jobs) if (!activeJobIds.includes(job.id)) await failAgentJob(job.id, "Job missing after worker reconnect");
  const cancelled = await db.select().from(agentJob).where(and(eq(agentJob.workerId, workerId),
    eq(agentJob.status, "CANCELLED"), isNotNull(agentJob.leaseExpiresAt)));
  for (const job of cancelled) {
    if (activeJobIds.includes(job.id)) connections.get(workerId)?.send({ type: "CANCEL", jobId: job.id });
    else await acknowledgeCancellation(job.id, workerId);
  }
  for (const id of activeJobIds) if (![...jobs, ...cancelled].some((job) => job.id === id)) connections.get(workerId)?.send({ type: "CANCEL", jobId: id });
}

export async function monitorWorkerHealth() {
  const stale = await db.select().from(worker).where(and(eq(worker.orchestratorId, orchestratorId),
    inArray(worker.status, ["IDLE", "BUSY"]), lt(worker.lastHeartbeat, new Date(Date.now() - 15_000))));
  for (const row of stale) {
    connections.get(row.id)?.close();
    connections.delete(row.id);
    await db.update(worker).set({ status: "OFFLINE" }).where(eq(worker.id, row.id));
  }
}

export async function detectExpiredJobs() {
  const expired = await db.select().from(agentJob).where(and(inArray(agentJob.status, ["ASSIGNED", "STARTING", "READY"]),
    lt(agentJob.leaseExpiresAt, new Date())));
  for (const job of expired) await recoverAgentJob(job.id);
  const cancelled = await db.select().from(agentJob).where(and(eq(agentJob.status, "CANCELLED"),
    lt(agentJob.leaseExpiresAt, new Date())));
  for (const job of cancelled) if (job.workerId) {
    await drainWorker(job.workerId);
    await acknowledgeCancellation(job.id, job.workerId);
  }
}

export async function recoverAgentJob(jobId: string) {
  // A disconnected worker may still be running the room session. Fail the lease instead of dispatching a duplicate voice agent.
  await failAgentJob(jobId, "Worker lease expired");
}

export async function drainWorker(workerId: string) {
  await db.update(worker).set({ status: "OFFLINE" }).where(eq(worker.id, workerId));
  connections.get(workerId)?.send({ type: "DRAIN" });
}

export async function shutdown() {
  for (const id of connections.keys()) await drainWorker(id);
}
