import { OrchestratorClient } from "./orchestrator/client.js";

const client = new OrchestratorClient();
client.start();

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void client.stop().finally(() => process.exit(0));
  });
}
