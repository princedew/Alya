import * as grpc from "@grpc/grpc-js";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { renameSync, writeFileSync, existsSync } from "node:fs";
import { workerControlService, type OrchestratorMessage, type WorkerMessage } from "@voice-agent/grpc-contract";
import { config } from "../config.js";
import { JobRunner } from "../jobs/runner.js";
import { extractContext, log, withSpan, workerConnected } from "@voice-agent/monitoring";

const WorkerClient = grpc.makeGenericClientConstructor(workerControlService, "WorkerControl");
const heartbeatMs = 5_000;
const disconnectedJobLimitMs = 25_000;
const credentials = config.ORCHESTRATOR_GRPC_CA_FILE
  ? grpc.credentials.createSsl(readFileSync(config.ORCHESTRATOR_GRPC_CA_FILE))
  : grpc.credentials.createInsecure();
if (!config.ORCHESTRATOR_GRPC_CA_FILE && !/^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(config.ORCHESTRATOR_GRPC_ADDRESS))
  throw new Error("Remote orchestrator connections require ORCHESTRATOR_GRPC_CA_FILE");

export class OrchestratorClient {
  private readonly client = new WorkerClient(config.ORCHESTRATOR_GRPC_ADDRESS, credentials);
  private readonly runner = new JobRunner((message) => this.report(message));
  private stream?: grpc.ClientDuplexStream<WorkerMessage, OrchestratorMessage>;
  private heartbeat?: ReturnType<typeof setInterval>;
  private reconnect?: ReturnType<typeof setTimeout>;
  private disconnectedTimer?: ReturnType<typeof setTimeout>;
  private readonly reportsPath = config.WORKER_REPORTS_FILE ?? `worker-reports-${config.WORKER_ID}.json`;
  private reports: WorkerMessage[] = this.loadReports();
  private sentReports = new Set<string>();
  private registered = false;
  private stopped = false;
  private attempt = 0;

  start(): void { this.connect(); }

  private connect(): void {
    if (this.stopped) return;
    const method = workerControlService.Connect;
    const stream = this.client.makeBidiStreamRequest<WorkerMessage, OrchestratorMessage>(
      method.path, method.requestSerialize, method.responseDeserialize as (buffer: Buffer) => OrchestratorMessage,
    );
    this.stream = stream;
    this.registered = false;
    const reportIds = this.reports.map((message) => message.jobId).filter((id): id is string => !!id);
    stream.write({ type: "REGISTER", workerId: config.WORKER_ID, token: config.ORCHESTRATOR_WORKER_TOKEN,
      maxConcurrentJobs: config.WORKER_MAX_CONCURRENT_JOBS, activeJobIds: [...new Set([...this.runner.activeJobIds, ...reportIds])] });
    stream.on("data", (message: OrchestratorMessage) => this.handleMessage(message));
    stream.on("error", (error: Error) => log("error", "orchestrator.stream.failed", { error }));
    stream.on("close", () => this.disconnected(stream));
    stream.on("end", () => this.disconnected(stream));
  }

  private handleMessage(message: OrchestratorMessage): void {
    if (message.type === "REGISTERED") {
      this.registered = true;
      workerConnected.set(1);
      this.attempt = 0;
      if (this.disconnectedTimer) clearTimeout(this.disconnectedTimer);
      this.disconnectedTimer = undefined;
      this.flushReports();
      if (this.heartbeat) clearInterval(this.heartbeat);
      this.heartbeat = setInterval(() => this.send({ type: "HEARTBEAT", workerId: config.WORKER_ID,
        activeJobIds: this.runner.activeJobIds }), heartbeatMs);
      this.send({ type: "HEARTBEAT", workerId: config.WORKER_ID, activeJobIds: this.runner.activeJobIds });
      log("info", "worker.registered");
      return;
    }
    if (message.type === "ACK" && message.reportId) {
      this.reports = this.reports.filter((report) => report.reportId !== message.reportId);
      this.persistReports();
      this.sentReports.delete(message.reportId);
      return;
    }
    switch (message.type) {
      case "DISPATCH": if (this.registered) void withSpan("agent.job.accept", async (span) => {
        if (message.conversationId) span.setAttribute("conversation.id", message.conversationId);
        await this.runner.handleDispatch(message);
      }, extractContext({ traceparent: message.traceparent ?? "", tracestate: message.tracestate ?? "" })).catch((error) => log("error", "worker.dispatch.failed", { error })); break;
      case "CANCEL": if (message.jobId) void this.runner.stopJob(message.jobId).catch((error) => log("error", "worker.cancel.failed", { error })); break;
      case "DRAIN": this.runner.setDraining(); break;
    }
  }

  private report(message: Pick<WorkerMessage, "type" | "jobId" | "error">): void {
    this.reports.push({ workerId: config.WORKER_ID, reportId: randomUUID(), ...message });
    this.persistReports();
    this.flushReports();
  }

  private loadReports(): WorkerMessage[] {
    if (!existsSync(this.reportsPath)) return [];
    const value: unknown = JSON.parse(readFileSync(this.reportsPath, "utf8"));
    if (!Array.isArray(value) || !value.every((item) => item && typeof item === "object" &&
      item.workerId === config.WORKER_ID && typeof item.reportId === "string" && typeof item.type === "string"))
      throw new Error("Invalid worker reports file");
    return value as WorkerMessage[];
  }

  private persistReports(): void {
    const temp = `${this.reportsPath}.${randomUUID()}.tmp`;
    writeFileSync(temp, JSON.stringify(this.reports), { mode: 0o600 });
    renameSync(temp, this.reportsPath);
  }

  private flushReports(): void {
    if (!this.registered || !this.stream) return;
    for (const report of this.reports) {
      if (!report.reportId || this.sentReports.has(report.reportId)) continue;
      if (!this.send(report)) break;
      this.sentReports.add(report.reportId);
    }
  }

  private send(message: WorkerMessage): boolean {
    if (!this.stream || this.stream.destroyed) return false;
    try { this.stream.write(message); return true; }
    catch (error) { log("error", "worker.report.send_failed", { error }); return false; }
  }

  private disconnected(stream: grpc.ClientDuplexStream<WorkerMessage, OrchestratorMessage>): void {
    if (this.stream !== stream) return;
    this.stream = undefined;
    this.registered = false;
    workerConnected.set(0);
    this.sentReports.clear();
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = undefined;
    if (this.stopped) return;
    if (!this.disconnectedTimer) this.disconnectedTimer = setTimeout(() => {
      if (!this.registered) void this.stop().finally(() => process.exit(1));
    }, disconnectedJobLimitMs);
    const delay = Math.min(1000 * 2 ** this.attempt++, 10_000);
    this.reconnect = setTimeout(() => this.connect(), delay);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.reconnect) clearTimeout(this.reconnect);
    if (this.heartbeat) clearInterval(this.heartbeat);
    if (this.disconnectedTimer) clearTimeout(this.disconnectedTimer);
    await this.runner.stopAll();
    this.flushReports();
    this.stream?.end();
    this.client.close();
  }
}
