import { afterAll, expect, test } from "bun:test";
import { type AddressInfo } from "node:net";
import { createServer } from "node:http";
import { captureError, configurePricing, extractContext, flushSentry, flushTracing, initializeSentry, initializeTracing, injectContext, observeStage, readMonitoringConfig, recordEstimatedCost, recordGeneration, registry, startMetricsServer, stopMetricsServer, withSpan } from "../src/index.ts";

afterAll(async () => { await stopMetricsServer(); });

test("concurrent observations appear in the protected scrape endpoint", async () => {
  const token = "t".repeat(32);
  const server = startMetricsServer(0, "127.0.0.1", token);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const port = (server.address() as AddressInfo).port;
  await Promise.all(Array.from({ length: 100 }, async () => { observeStage("test_concurrent", 25); }));
  expect((await fetch(`http://127.0.0.1:${port}/metrics`)).status).toBe(401);
  const response = await fetch(`http://127.0.0.1:${port}/metrics`, { headers: { Authorization: `Bearer ${token}` } });
  expect(response.status).toBe(200);
  const count = (await response.text()).split("\n").find((line) => line.startsWith("voice_stage_duration_seconds_count{") && line.includes('stage="test_concurrent"'));
  expect(count).toContain(" 100");
});

test("cost is emitted only for configured rates", async () => {
  configurePricing('{"google/test":{"inputPerMillionTokensUsd":2,"outputPerMillionTokensUsd":4}}');
  expect(recordEstimatedCost("llm", "google", "test", { inputTokens: 1_000_000, outputTokens: 500_000 })).toBe(4);
  expect(recordEstimatedCost("llm", "google", "unpriced", { inputTokens: 100 })).toBeUndefined();
  expect(await registry.metrics()).toMatch(/voice_estimated_cost_usd_total\{stage="llm",provider="google",model="test",service="unknown"\} 4/);
});

test("trace context propagates and spans reach an OTLP receiver", async () => {
  let exports = 0;
  let langfuseExports = 0;
  const receiver = createServer((request, response) => {
    if (request.url === "/v1/traces") exports += 1;
    request.resume();
    request.on("end", () => { response.writeHead(200, { "Content-Type": "application/x-protobuf" }); response.end(); });
  });
  receiver.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => receiver.once("listening", resolve));
  const port = (receiver.address() as AddressInfo).port;
  const langfuse = createServer((request, response) => {
    if (request.url === "/api/public/otel/v1/traces" && request.headers.authorization === `Basic ${Buffer.from("public:secret").toString("base64")}` && request.headers["x-langfuse-ingestion-version"] === "4") langfuseExports += 1;
    request.resume(); request.on("end", () => response.writeHead(200, { "Content-Type": "application/x-protobuf" }).end());
  });
  langfuse.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => langfuse.once("listening", resolve));
  const langfusePort = (langfuse.address() as AddressInfo).port;
  initializeTracing("test", readMonitoringConfig({ OTEL_EXPORTER_OTLP_ENDPOINT: `http://127.0.0.1:${port}`,
    LANGFUSE_PUBLIC_KEY: "public", LANGFUSE_SECRET_KEY: "secret", LANGFUSE_BASE_URL: `http://127.0.0.1:${langfusePort}` }));
  let parent = "";
  let child = "";
  await withSpan("parent", async () => {
    const carrier = injectContext({});
    parent = carrier.traceparent ?? "";
    await withSpan("child", async () => { child = injectContext({}).traceparent ?? ""; }, extractContext(carrier));
    recordGeneration({ conversationId: "conversation-1", provider: "google", model: "test-model", durationMs: 20, inputTokens: 5, outputTokens: 10, cancelled: false }, carrier);
  });
  await flushTracing();
  await new Promise<void>((resolve) => receiver.close(() => resolve()));
  await new Promise<void>((resolve) => langfuse.close(() => resolve()));
  expect(parent).toMatch(/^00-[a-f0-9]{32}-[a-f0-9]{16}-01$/);
  expect(child.slice(3, 35)).toBe(parent.slice(3, 35));
  expect(child).not.toBe(parent);
  expect(exports).toBeGreaterThan(0);
  expect(langfuseExports).toBeGreaterThan(0);
});

test("Sentry receives a sanitized error envelope", async () => {
  const envelopes: string[] = [];
  const receiver = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => { envelopes.push(Buffer.concat(chunks).toString("utf8")); response.writeHead(200).end("{}"); });
  });
  receiver.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => receiver.once("listening", resolve));
  const port = (receiver.address() as AddressInfo).port;
  initializeSentry(readMonitoringConfig({ SENTRY_DSN: `http://public@127.0.0.1:${port}/1` }));
  captureError(new Error("private-token-must-not-leak"), "test.failure");
  await flushSentry();
  await new Promise<void>((resolve) => receiver.close(() => resolve()));
  expect(envelopes.length).toBeGreaterThan(0);
  expect(envelopes.join("\n")).toContain("test.failure");
  expect(envelopes.join("\n")).not.toContain("private-token-must-not-leak");
});
