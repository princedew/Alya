import * as grpc from "@grpc/grpc-js";
import type {
  OrchestratorMessage,
  WorkerMessage,
} from "@voice-agent/grpc-contract";
import {
  authenticateWorker,
  disconnectWorker,
  handleWorkerMessage,
  isCurrentWorkerConnection,
  registerWorker,
} from "../../state.js";

export const Connect: grpc.handleBidiStreamingCall<
  WorkerMessage,
  OrchestratorMessage
> = (stream) => {
  let workerId: string | undefined;
  let processing = Promise.resolve();
  const send = (message: OrchestratorMessage) => stream.write(message);
  const close = () => stream.end();
  stream.on("data", (message: WorkerMessage) => {
    processing = processing
      .then(async () => {
        if (!workerId) {
          if (message.type !== "REGISTER" || !authenticateWorker(message)) {
            stream.destroy(
              Object.assign(new Error("Worker authentication failed"), {
                code: grpc.status.UNAUTHENTICATED,
              }),
            );
            return;
          }
          workerId = message.workerId;
          await registerWorker(message, send, close, stream.getPeer());
        } else if (
          message.workerId === workerId &&
          isCurrentWorkerConnection(workerId, send)
        ) {
          await handleWorkerMessage(workerId, message);
          if (message.reportId)
            send({ type: "ACK", reportId: message.reportId });
        }
      })
      .catch((error) => {
        console.error("Worker stream error", error);
        stream.destroy(
          error instanceof Error ? error : new Error(String(error)),
        );
      });
  });
  const cleanup = () => {
    if (workerId) void disconnectWorker(workerId, send).catch(console.error);
  };
  stream.on("end", () => {
    cleanup();
    stream.end();
  });
  stream.on("error", cleanup);
  stream.on("close", cleanup);
};
