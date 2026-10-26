import "dotenv/config";
import express from "express";

import { attachWebSocketServer } from "./ws-server.js";

const { PORT } = process.env;

if (!PORT) {
  throw new Error("PORT are required");
}

const app = express();

app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});


const server = app.listen(Number(PORT), () => {
  console.log(`HTTP server listening on port ${PORT}`);
});

attachWebSocketServer(server, prisma);

async function shutdown() {
  console.log("Shutting down server");

  server.close();
  await prisma.disconnect();
}

process.on("SIGINT", () => {
  void shutdown().finally(() => process.exit(0));
});

process.on("SIGTERM", () => {
  void shutdown().finally(() => process.exit(0));
});
