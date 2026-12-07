import * as grpc from "@grpc/grpc-js";
import { workerControlService, type OrchestratorMessage, type WorkerMessage } from "@voice-agent/grpc-contract";
import { config } from "../config.js";
import { JobRunner } from "../jobs/runner.js";

const WorkerClient = grpc.makeGenericClientConstructor(workerControlService, "WorkerControl");
const heartbeatMs = 5_000;
const disconnectedJobLimitMs = 25_000;

export class OrchestratorClient {
  private readonly client = new WorkerClient(config.ORCHESTRATOR_GRPC_ADDRESS, grpc.credentials.createInsecure());
  private readonly runner = new JobRunner((message) => this.report(message));
  private stream?: grpc.ClientDuplexStream<WorkerMessage, OrchestratorMessage>;
  private heartbeat?: ReturnType<typeof setInterval>;
  private reconnect?: ReturnType<typeof setTimeout>;
  private disconnectedTimer?: ReturnType<typeof setTimeout>;
  private reports: WorkerMessage[] = [];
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
    stream.on("error", (error: Error) => console.error("Orchestrator stream error", error.message));
    stream.on("close", () => this.disconnected(stream));
    stream.on("end", () => this.disconnected(stream));
  }

  private handleMessage(message: OrchestratorMessage): void {
    if (message.type === "REGISTERED") {
      this.registered = true;
      this.attempt = 0;
      if (this.disconnectedTimer) clearTimeout(this.disconnectedTimer);
      this.disconnectedTimer = undefined;
      this.flushReports();
      if (this.heartbeat) clearInterval(this.heartbeat);
      this.heartbeat = setInterval(() => this.send({ type: "HEARTBEAT", workerId: config.WORKER_ID,
        activeJobIds: this.runner.activeJobIds }), heartbeatMs);
      this.send({ type: "HEARTBEAT", workerId: config.WORKER_ID, activeJobIds: this.runner.activeJobIds });
      console.log(`Worker ${config.WORKER_ID} registered with orchestrator`);
      return;
    }
    switch (message.type) {
      case "DISPATCH": if (this.registered) void this.runner.handleDispatch(message).catch(console.error); break;
      case "CANCEL": if (message.jobId) void this.runner.stopJob(message.jobId).catch(console.error); break;
      case "DRAIN": this.runner.setDraining(); break;
    }
  }

  private report(message: Pick<WorkerMessage, "type" | "jobId" | "error">): void {
    this.reports.push({ workerId: config.WORKER_ID, ...message });
    this.flushReports();
  }

  private flushReports(): void {
    if (!this.registered || !this.stream) return;
    while (this.reports.length > 0) {
      const report = this.reports[0];
      if (!report || !this.send(report)) break;
      this.reports.shift();
    }
  }

  private send(message: WorkerMessage): boolean {
    if (!this.stream || this.stream.destroyed) return false;
    try { this.stream.write(message); return true; }
    catch (error) { console.error("Failed to send worker message", error); return false; }
  }

  private disconnected(stream: grpc.ClientDuplexStream<WorkerMessage, OrchestratorMessage>): void {
    if (this.stream !== stream) return;
    this.stream = undefined;
    this.registered = false;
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
