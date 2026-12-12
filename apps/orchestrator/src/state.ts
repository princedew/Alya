import { randomUUID, timingSafeEqual } from "node:crypto";
import { and, eq, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { createTransactionalDb } from "@voice-agent/db";
import {
  agentJob,
  conversation,
  orchestrator,
  worker,
} from "@voice-agent/db/schema";
import type {
  OrchestratorMessage,
  WorkerMessage,
} from "@voice-agent/grpc-contract";
import { injectContext, workerConnections } from "@voice-agent/monitoring";

const databaseUrl = process.env.DATABASE_URL;
const workerToken = process.env.ORCHESTRATOR_WORKER_TOKEN;
if (!databaseUrl) throw new Error("DATABASE_URL is required");
if (!workerToken || workerToken.length < 32)
  throw new Error("ORCHESTRATOR_WORKER_TOKEN must be at least 32 characters");
const database = createTransactionalDb(databaseUrl);
export const db = database.db;
export const orchestratorId = process.env.ORCHESTRATOR_ID ?? randomUUID();
const connections = new Map<
  string,
  { send: (message: OrchestratorMessage) => void; close: () => void }
>();
const leaseMs = 30_000;
type Job = typeof agentJob.$inferSelect;

export async function initialize() {
  await db
    .insert(orchestrator)
    .values({ id: orchestratorId })
    .onConflictDoNothing();
  await db
    .update(worker)
    .set({ status: "OFFLINE" })
    .where(eq(worker.orchestratorId, orchestratorId));
}

export function authenticateWorker(message: WorkerMessage) {
  const actual = Buffer.from(message.token ?? "");
  const expected = Buffer.from(workerToken!);
  return (
    actual.length === expected.length &&
    timingSafeEqual(actual, expected) &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      message.workerId,
    ) &&
    Number.isInteger(message.maxConcurrentJobs) &&
    (message.maxConcurrentJobs ?? 0) > 0 &&
    (message.maxConcurrentJobs ?? 0) <= 10_000
  );
}

export async function registerWorker(
  message: WorkerMessage,
  send: (message: OrchestratorMessage) => void,
  close: () => void,
  ip: string,
) {
  const previous = connections.get(message.workerId);
  previous?.close();
  connections.set(message.workerId, { send, close });
  workerConnections.set(connections.size);
  await db
    .insert(worker)
    .values({
      id: message.workerId,
      orchestratorId,
      ip,
      status: "IDLE",
      lastHeartbeat: new Date(),
      maxConcurrentJobs: message.maxConcurrentJobs!,
    })
    .onConflictDoUpdate({
      target: worker.id,
      set: {
        orchestratorId,
        ip,
        status: "IDLE",
        lastHeartbeat: new Date(),
        maxConcurrentJobs: message.maxConcurrentJobs!,
      },
    });
  await reconcileWorkerJobs(message.workerId, message.activeJobIds ?? []);
  const active = await db
    .select()
    .from(agentJob)
    .where(
      and(
        eq(agentJob.workerId, message.workerId),
        sql`(${agentJob.status} in ('ASSIGNED', 'STARTING', 'READY') or (${agentJob.status} = 'CANCELLED' and ${agentJob.leaseExpiresAt} is not null))`,
      ),
    );
  await db
    .update(worker)
    .set({ activeJobs: active.length, status: active.length ? "BUSY" : "IDLE" })
    .where(eq(worker.id, message.workerId));
  send({ type: "REGISTERED" });
}

export async function disconnectWorker(
  workerId: string,
  send: (message: OrchestratorMessage) => void,
) {
  if (connections.get(workerId)?.send !== send) return;
  await db
    .update(worker)
    .set({ status: "OFFLINE" })
    .where(eq(worker.id, workerId));
  await db
    .update(agentJob)
    .set({
      leaseExpiresAt: sql`greatest(${agentJob.leaseExpiresAt}, now() + interval '30 seconds')`,
    })
    .where(
      and(
        eq(agentJob.workerId, workerId),
        inArray(agentJob.status, ["ASSIGNED", "STARTING", "READY"]),
      ),
    );
  if (connections.get(workerId)?.send === send) connections.delete(workerId);
  workerConnections.set(connections.size);
}

export function isCurrentWorkerConnection(
  workerId: string,
  send: (message: OrchestratorMessage) => void,
) {
  return connections.get(workerId)?.send === send;
}

export async function updateWorkerHeartbeat(
  workerId: string,
  message: WorkerMessage,
) {
  await db
    .update(worker)
    .set({
      lastHeartbeat: new Date(),
      cpuUsage: message.cpuUsage,
      ramUsage: message.ramUsage,
    })
    .where(eq(worker.id, workerId));
  const activeIds = message.activeJobIds ?? [];
  if (activeIds.length)
    await db
      .update(agentJob)
      .set({ leaseExpiresAt: new Date(Date.now() + leaseMs) })
      .where(
        and(
          eq(agentJob.workerId, workerId),
          inArray(agentJob.id, activeIds),
          inArray(agentJob.status, ["ASSIGNED", "STARTING", "READY"]),
        ),
      );
}

export async function findAvailableWorker() {
  const rows = await db
    .select()
    .from(worker)
    .where(
      and(
        eq(worker.orchestratorId, orchestratorId),
        inArray(worker.status, ["IDLE", "BUSY"]),
        sql`${worker.activeJobs} < ${worker.maxConcurrentJobs}`,
        sql`${worker.lastHeartbeat} > now() - interval '15 seconds'`,
      ),
    )
    .orderBy(worker.activeJobs)
    .limit(20);
  return rows.find((row) => connections.has(row.id));
}

async function releaseCapacity(
  tx: Pick<typeof db, "update">,
  workerId: string | null,
) {
  if (!workerId) return;
  await tx
    .update(worker)
    .set({
      activeJobs: sql`greatest(${worker.activeJobs} - 1, 0)`,
      status: sql`case when ${worker.status} = 'OFFLINE' then 'OFFLINE'::worker_status when ${worker.activeJobs} <= 1 then 'IDLE'::worker_status else 'BUSY'::worker_status end`,
    })
    .where(eq(worker.id, workerId));
}

export async function createAgentJob(
  conversationId: string,
  roomName: string,
  companionId: string,
) {
  const [record] = await db
    .select({ status: conversation.status })
    .from(conversation)
    .where(eq(conversation.id, conversationId))
    .limit(1);
  if (!record || record.status !== "ACTIVE")
    throw new Error("Conversation is no longer active");
  const [job] = await db
    .insert(agentJob)
    .values({ conversationId, roomName, companionId, status: "PENDING" })
    .onConflictDoNothing()
    .returning();
  if (job) return { job, created: true };
  const existing = await getJob(conversationId);
  if (!existing) throw new Error("Could not create agent job");
  return { job: existing, created: false };
}

export async function dispatchJobToWorker(job: Job, workerId: string) {
  const connection = connections.get(workerId);
  if (!connection) return false;
  const assigned = await db.transaction(async (tx) => {
    const [pending] = await tx
      .select({ status: agentJob.status })
      .from(agentJob)
      .where(eq(agentJob.id, job.id))
      .for("update")
      .limit(1);
    if (pending?.status !== "PENDING") return false;
    const [record] = await tx
      .select({ status: conversation.status })
      .from(conversation)
      .where(eq(conversation.id, job.conversationId))
      .for("update")
      .limit(1);
    if (!record || record.status !== "ACTIVE") return false;
    const [reserved] = await tx
      .update(worker)
      .set({ activeJobs: sql`${worker.activeJobs} + 1`, status: "BUSY" })
      .where(
        and(
          eq(worker.id, workerId),
          sql`${worker.activeJobs} < ${worker.maxConcurrentJobs}`,
          inArray(worker.status, ["IDLE", "BUSY"]),
        ),
      )
      .returning();
    if (!reserved) return false;
    const [changed] = await tx
      .update(agentJob)
      .set({
        workerId,
        status: "ASSIGNED",
        attempts: sql`${agentJob.attempts} + 1`,
        leaseExpiresAt: new Date(Date.now() + leaseMs),
      })
      .where(and(eq(agentJob.id, job.id), eq(agentJob.status, "PENDING")))
      .returning();
    if (!changed) {
      await releaseCapacity(tx, workerId);
      return false;
    }
    await tx
      .update(conversation)
      .set({ workerId, orchestratorId })
      .where(eq(conversation.id, job.conversationId));
    return true;
  });
  if (!assigned) return false;
  try {
    connection.send({
      type: "DISPATCH",
      jobId: job.id,
      conversationId: job.conversationId,
      roomName: job.roomName,
      companionId: job.companionId,
      ...injectContext({}),
    });
    return true;
  } catch (error) {
    await failAgentJob(job.id, String(error));
    return false;
  }
}

export async function getJob(conversationId: string) {
  const [job] = await db
    .select()
    .from(agentJob)
    .where(eq(agentJob.conversationId, conversationId))
    .limit(1);
  return job;
}

async function transition(
  jobId: string,
  from: Job["status"][],
  to: Job["status"],
  error?: string,
) {
  return db.transaction(async (tx) => {
    const [job] = await tx
      .update(agentJob)
      .set({
        status: to,
        error: error ?? null,
        leaseExpiresAt:
          to === "COMPLETED" || to === "FAILED"
            ? null
            : new Date(Date.now() + leaseMs),
      })
      .where(and(eq(agentJob.id, jobId), inArray(agentJob.status, from)))
      .returning();
    if (job && (to === "COMPLETED" || to === "FAILED")) {
      await tx
        .update(conversation)
        .set({
          status: to === "COMPLETED" ? "COMPLETED" : "INTERRUPTED",
          endedAt: new Date(),
        })
        .where(
          and(
            eq(conversation.id, job.conversationId),
            eq(conversation.status, "ACTIVE"),
          ),
        );
      if (job.workerId) await releaseCapacity(tx, job.workerId);
    }
    return job;
  });
}

export const handleJobAccepted = (jobId: string) =>
  transition(jobId, ["ASSIGNED"], "STARTING");
export const handleJobRejected = (jobId: string, error?: string) =>
  transition(jobId, ["ASSIGNED"], "FAILED", error ?? "Worker rejected job");
export const handleSessionReady = (jobId: string) =>
  transition(jobId, ["STARTING"], "READY");
export const completeAgentJob = (jobId: string) =>
  transition(jobId, ["STARTING", "READY"], "COMPLETED");
export const failAgentJob = (jobId: string, error: string) =>
  transition(
    jobId,
    ["PENDING", "ASSIGNED", "STARTING", "READY"],
    "FAILED",
    error,
  );

export async function cancelAgentJob(conversationId: string) {
  const job = await getJob(conversationId);
  if (!job) return null;
  const changed = await transition(
    job.id,
    ["PENDING", "ASSIGNED", "STARTING", "READY"],
    "CANCELLED",
  );
  if (changed?.workerId)
    connections
      .get(changed.workerId)
      ?.send({ type: "CANCEL", jobId: changed.id });
  else if (changed)
    await db
      .update(agentJob)
      .set({ leaseExpiresAt: null })
      .where(eq(agentJob.id, changed.id));
  return changed ?? getJob(conversationId);
}

async function acknowledgeCancellation(jobId: string, workerId: string) {
  await db.transaction(async (tx) => {
    const [job] = await tx
      .update(agentJob)
      .set({ leaseExpiresAt: null })
      .where(
        and(
          eq(agentJob.id, jobId),
          eq(agentJob.workerId, workerId),
          eq(agentJob.status, "CANCELLED"),
          isNotNull(agentJob.leaseExpiresAt),
        ),
      )
      .returning();
    if (job) await releaseCapacity(tx, workerId);
  });
}

export async function handleWorkerMessage(
  workerId: string,
  message: WorkerMessage,
) {
  if (message.type === "HEARTBEAT") {
    await updateWorkerHeartbeat(workerId, message);
    return;
  }
  if (!message.jobId) return;
  const [job] = await db
    .select()
    .from(agentJob)
    .where(and(eq(agentJob.id, message.jobId), eq(agentJob.workerId, workerId)))
    .limit(1);
  if (!job) return;
  switch (message.type) {
    case "ACCEPTED":
      await handleJobAccepted(job.id);
      break;
    case "REJECTED":
      await handleJobRejected(job.id, message.error);
      break;
    case "READY":
      await handleSessionReady(job.id);
      break;
    case "COMPLETED":
      await completeAgentJob(job.id);
      break;
    case "FAILED":
      await failAgentJob(job.id, message.error ?? "Worker reported failure");
      break;
    case "CANCELLED":
      await acknowledgeCancellation(job.id, workerId);
      break;
  }
}

export async function reconcileWorkerJobs(
  workerId: string,
  activeJobIds: string[],
) {
  const jobs = await db
    .select()
    .from(agentJob)
    .where(
      and(
        eq(agentJob.workerId, workerId),
        inArray(agentJob.status, ["ASSIGNED", "STARTING", "READY"]),
      ),
    );
  for (const job of jobs)
    if (!activeJobIds.includes(job.id))
      await failAgentJob(job.id, "Job missing after worker reconnect");
  const cancelled = await db
    .select()
    .from(agentJob)
    .where(
      and(
        eq(agentJob.workerId, workerId),
        eq(agentJob.status, "CANCELLED"),
        isNotNull(agentJob.leaseExpiresAt),
      ),
    );
  for (const job of cancelled) {
    if (activeJobIds.includes(job.id))
      connections.get(workerId)?.send({ type: "CANCEL", jobId: job.id });
    else await acknowledgeCancellation(job.id, workerId);
  }
  for (const id of activeJobIds)
    if (![...jobs, ...cancelled].some((job) => job.id === id))
      connections.get(workerId)?.send({ type: "CANCEL", jobId: id });
}

export async function monitorWorkerHealth() {
  const stale = await db
    .select()
    .from(worker)
    .where(
      and(
        eq(worker.orchestratorId, orchestratorId),
        inArray(worker.status, ["IDLE", "BUSY"]),
        lt(worker.lastHeartbeat, new Date(Date.now() - 15_000)),
      ),
    );
  for (const row of stale) {
    const connection = connections.get(row.id);
    await db
      .update(worker)
      .set({ status: "OFFLINE" })
      .where(eq(worker.id, row.id));
    await db
      .update(agentJob)
      .set({
        leaseExpiresAt: sql`greatest(${agentJob.leaseExpiresAt}, now() + interval '30 seconds')`,
      })
      .where(
        and(
          eq(agentJob.workerId, row.id),
          inArray(agentJob.status, ["ASSIGNED", "STARTING", "READY"]),
        ),
      );
    if (connection && connections.get(row.id) === connection) {
      connection.close();
      connections.delete(row.id);
    }
  }
}

export async function detectExpiredJobs() {
  const expired = await db
    .select()
    .from(agentJob)
    .where(
      and(
        inArray(agentJob.status, ["ASSIGNED", "STARTING", "READY"]),
        lt(agentJob.leaseExpiresAt, new Date()),
      ),
    );
  for (const job of expired) await recoverAgentJob(job.id);
  const cancelled = await db
    .select()
    .from(agentJob)
    .where(
      and(
        eq(agentJob.status, "CANCELLED"),
        lt(agentJob.leaseExpiresAt, new Date()),
      ),
    );
  for (const job of cancelled)
    if (job.workerId) {
      await drainWorker(job.workerId);
      await acknowledgeCancellation(job.id, job.workerId);
    }
  await assignPendingJobs();
}

export async function recoverAgentJob(jobId: string) {
  const [job] = await db
    .select()
    .from(agentJob)
    .where(eq(agentJob.id, jobId))
    .limit(1);
  if (
    !job ||
    !["ASSIGNED", "STARTING", "READY"].includes(job.status) ||
    !job.leaseExpiresAt ||
    job.leaseExpiresAt > new Date()
  )
    return;
  const connection = job.workerId ? connections.get(job.workerId) : undefined;
  if (job.workerId && connection) {
    // Give the worker's 25-second disconnect watchdog time to stop its session.
    await db
      .update(agentJob)
      .set({ leaseExpiresAt: new Date(Date.now() + leaseMs) })
      .where(
        and(
          eq(agentJob.id, jobId),
          inArray(agentJob.status, ["ASSIGNED", "STARTING", "READY"]),
          lt(agentJob.leaseExpiresAt, new Date()),
        ),
      );
    await db
      .update(worker)
      .set({ status: "OFFLINE" })
      .where(eq(worker.id, job.workerId));
    if (connections.get(job.workerId) === connection) {
      connection.close();
      connections.delete(job.workerId);
    }
    return;
  }
  if (job.attempts >= 3) {
    await failAgentJob(jobId, "Worker lease expired after three attempts");
    return;
  }
  await db.transaction(async (tx) => {
    const [changed] = await tx
      .update(agentJob)
      .set({
        status: "PENDING",
        workerId: null,
        leaseExpiresAt: null,
        error: "Worker lease expired; awaiting reassignment",
      })
      .where(
        and(
          eq(agentJob.id, jobId),
          inArray(agentJob.status, ["ASSIGNED", "STARTING", "READY"]),
          lt(agentJob.leaseExpiresAt, new Date()),
        ),
      )
      .returning();
    if (changed) {
      await tx
        .update(conversation)
        .set({ workerId: null })
        .where(eq(conversation.id, changed.conversationId));
      await releaseCapacity(tx, changed.workerId);
    }
  });
}

export async function assignPendingJobs() {
  const pending = await db
    .select()
    .from(agentJob)
    .where(eq(agentJob.status, "PENDING"))
    .limit(20);
  for (const job of pending) {
    const [record] = await db
      .select({ status: conversation.status })
      .from(conversation)
      .where(eq(conversation.id, job.conversationId))
      .limit(1);
    if (!record || record.status !== "ACTIVE") {
      await cancelAgentJob(job.conversationId);
      continue;
    }
    const available = await findAvailableWorker();
    if (!available) break;
    await dispatchJobToWorker(job, available.id);
  }
}

export async function drainWorker(workerId: string) {
  await db
    .update(worker)
    .set({ status: "OFFLINE" })
    .where(eq(worker.id, workerId));
  connections.get(workerId)?.send({ type: "DRAIN" });
}

export async function shutdown() {
  for (const [id, connection] of connections) {
    await drainWorker(id);
    connection.close();
  }
}

export async function closeDatabase() {
  await database.pool.end();
}
