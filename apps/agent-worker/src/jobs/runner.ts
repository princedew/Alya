import { AgentSessionEventTypes, type AgentSession } from "@livekit/agents";
import { RoomEvent, type Room } from "@livekit/rtc-node";
import { createDb } from "@voice-agent/db";
import { companion } from "@voice-agent/db/schema";
import type { OrchestratorMessage, WorkerMessage } from "@voice-agent/grpc-contract";
import { eq } from "drizzle-orm";
import { createAgentSession } from "../agent/session.js";
import { observeSession } from "../agent/observe.js";
import { activeConversations, audioDisconnects, captureError, conversationCost, conversationDuration, conversations, log, timeDatabaseOperation, workerCapacity, workerSessions } from "@voice-agent/monitoring";
import { config } from "../config.js";
import { connectToLiveKitRoom, deleteLiveKitRoom } from "../livekit/room.js";

const db = createDb(config.DATABASE_URL);
type Dispatch = Required<Pick<OrchestratorMessage, "jobId" | "conversationId" | "roomName" | "companionId">> & Pick<OrchestratorMessage, "traceparent" | "tracestate">;
type Finish = { type: "COMPLETED" | "CANCELLED" | "FAILED"; error?: string };
type RunningJob = { dispatch: Dispatch; abort: AbortController; task: Promise<void>; finish?: Finish; room?: Room; session?: AgentSession };

function errorMessage(value: unknown): string {
  if (value instanceof Error) return value.message;
  if (value && typeof value === "object" && "error" in value && value.error instanceof Error) return value.error.message;
  return String(value);
}

export class JobRunner {
  private readonly jobs = new Map<string, RunningJob>();
  private draining = false;

  constructor(private readonly report: (message: Pick<WorkerMessage, "type" | "jobId" | "error">) => void) {}

  get activeJobIds(): string[] { return [...this.jobs.keys()]; }

  get activeCount(): number { return this.jobs.size; }

  setDraining(): void { this.draining = true; }

  async handleDispatch(message: OrchestratorMessage): Promise<void> {
    const { jobId, conversationId, roomName, companionId } = message;
    if (!jobId || !conversationId || !roomName || !companionId) {
      if (jobId) this.report({ type: "REJECTED", jobId, error: "Incomplete dispatch" });
      return;
    }
    if (this.jobs.has(jobId)) { this.report({ type: "ACCEPTED", jobId }); return; }
    if (this.draining || this.jobs.size >= config.WORKER_MAX_CONCURRENT_JOBS) {
      this.report({ type: "REJECTED", jobId, error: this.draining ? "Worker draining" : "Worker at capacity" });
      return;
    }
    const dispatch: Dispatch = { jobId, conversationId, roomName, companionId, traceparent: message.traceparent, tracestate: message.tracestate };
    const job: RunningJob = { dispatch, abort: new AbortController(), task: Promise.resolve() };
    this.jobs.set(jobId, job);
    workerCapacity.set(config.WORKER_MAX_CONCURRENT_JOBS);
    workerSessions.set(this.jobs.size);
    activeConversations.inc();
    this.report({ type: "ACCEPTED", jobId });
    job.task = this.run(job);
  }

  async stopJob(jobId: string, finish: Finish = { type: "CANCELLED" }): Promise<void> {
    const job = this.jobs.get(jobId);
    if (!job) {
      if (finish.type === "CANCELLED") this.report({ type: "CANCELLED", jobId });
      return;
    }
    if (!job.finish) job.finish = finish;
    job.abort.abort();
    job.session?.shutdown({ drain: false });
    await job.task;
  }

  async stopAll(): Promise<void> {
    this.draining = true;
    await Promise.all(this.activeJobIds.map((id) => this.stopJob(id)));
  }

  private async run(job: RunningJob): Promise<void> {
    const { jobId, companionId, roomName, conversationId } = job.dispatch;
    const started = performance.now();
    let costUsd = 0;
    let session: ReturnType<typeof createAgentSession>["session"] | undefined;
    try {
      const [record] = await timeDatabaseOperation("worker.companion_lookup", () => db.select().from(companion).where(eq(companion.id, companionId)).limit(1));
      if (!record) throw new Error(`Companion ${companionId} not found`);
      if (job.abort.signal.aborted) return;
      const room = await connectToLiveKitRoom(roomName, jobId);
      job.room = room;
      if (job.abort.signal.aborted) return;
      const created = createAgentSession(record);
      session = created.session;
      observeSession(session, conversationId, (amount) => { costUsd += amount; },
        { traceparent: job.dispatch.traceparent ?? "", tracestate: job.dispatch.tracestate ?? "" },
        { stt: record.voiceConfig.sttModel ?? config.GEMINI_STT_MODEL,
          llm: record.voiceConfig.llmModel?.startsWith("gemini-") ? record.voiceConfig.llmModel : config.GEMINI_LLM_MODEL,
          tts: record.voiceConfig.ttsModel ?? config.GEMINI_TTS_MODEL });
      job.session = session;
      let hadParticipant = room.remoteParticipants.size > 0;
      room.on(RoomEvent.ParticipantConnected, () => { hadParticipant = true; });
      room.on(RoomEvent.ParticipantDisconnected, () => {
        if (hadParticipant && room.remoteParticipants.size === 0)
          void this.stopJob(jobId, { type: "COMPLETED" });
      });
      room.on(RoomEvent.Disconnected, () => {
        if (!job.abort.signal.aborted) { audioDisconnects.inc(); captureError(new Error("RoomDisconnected"), "audio.room.disconnected"); }
        if (!job.abort.signal.aborted) void this.stopJob(jobId, { type: "FAILED", error: "LiveKit room disconnected" });
      });
      session.on(AgentSessionEventTypes.Error, (event) => {
        void this.stopJob(jobId, { type: "FAILED", error: errorMessage(event.error) });
      });
      session.on(AgentSessionEventTypes.Close, (event) => {
        if (!job.abort.signal.aborted) void this.stopJob(jobId, event.error
          ? { type: "FAILED", error: errorMessage(event.error) } : { type: "COMPLETED" });
      });
      await session.start({ agent: created.agent, room });
      if (job.abort.signal.aborted) return;
      this.report({ type: "READY", jobId });
      await new Promise<void>((resolve) => job.abort.signal.addEventListener("abort", () => resolve(), { once: true }));
    } catch (error) {
      captureError(error, "worker.job.failed");
      if (!job.finish) job.finish = { type: "FAILED", error: errorMessage(error) };
    } finally {
      try { await session?.close(); } catch (error) { log("error", "worker.session.cleanup_failed", { error }); }
      try { await job.room?.disconnect(); } catch (error) { log("error", "worker.room.cleanup_failed", { error }); }
      if (job.finish?.type !== "CANCELLED") {
        try { await deleteLiveKitRoom(roomName); }
        catch (error) { log("error", "worker.room.delete_failed", { error }); }
      }
      this.jobs.delete(jobId);
      workerSessions.set(this.jobs.size);
      activeConversations.dec();
      const outcome = job.finish?.type === "FAILED" ? "failed" : job.finish?.type === "CANCELLED" ? "interrupted" : "completed";
      conversations.inc({ outcome });
      conversationDuration.observe((performance.now() - started) / 1000);
      if (costUsd > 0) conversationCost.observe(costUsd);
      this.report({ jobId, ...(job.finish ?? { type: "COMPLETED" }) });
    }
  }
}
