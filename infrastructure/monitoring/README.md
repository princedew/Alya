# Monitoring

The three Node services use `@voice-agent/monitoring`. Each process has its own Prometheus registry. The API creates an HTTP span for each request. The server injects W3C trace headers into the gRPC call; the orchestrator passes them in dispatch messages to the worker. The worker records LiveKit's native pipeline events. OpenTelemetry sends traces to the local collector when `OTEL_EXPORTER_OTLP_ENDPOINT` is set and to Langfuse Cloud when its keys are set. Sentry receives sanitized error categories when `SENTRY_DSN` is set.

## Local setup

1. Copy the root `.env.example` to `.env` and set the application credentials. Do not commit `.env`.
2. Set `METRICS_TOKEN` to a random string of at least 32 characters. Write exactly the same string, with no newline, to `infrastructure/monitoring/secrets/metrics-token`.
3. Set `PROMETHEUS_HOST=0.0.0.0` in `.env` so Docker can reach the host processes. The metrics listener requires `METRICS_TOKEN` on a non-loopback address. Limit inbound access to the metrics ports with the host firewall. When Prometheus runs on the same host without Docker, keep the default `127.0.0.1` bind address.
4. Set `GRAFANA_ADMIN_PASSWORD` in `infrastructure/monitoring/.env`, then run `docker compose -f infrastructure/monitoring/docker-compose.yml up -d` from the repo root.
5. Set `OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318` in the root `.env` and start the app with `bun run dev:all`.

Prometheus is at `http://localhost:9090`; Grafana is at `http://localhost:3001`. Grafana provisions Prometheus and six dashboards from the checked-in JSON files. Prometheus scrapes the server on port 9101, the orchestrator on 9102, and one worker on 9103. Give each additional worker a unique `PROMETHEUS_PORT` and add a scrape target. The metrics listener only serves `/metrics`; it expects `Authorization: Bearer <METRICS_TOKEN>`.

The collector's debug exporter writes trace summaries to its container logs. Langfuse is the searchable trace backend for LLM generations. Set `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, and `LANGFUSE_BASE_URL` for the cloud region in the root `.env`. The app sends model names, token counts, timing, and trace relationships. It does not send prompts, transcripts, or audio. Set `SENTRY_DSN` to send sanitized error categories to Sentry. Each service may use a different DSN in a separately deployed environment; the shared root `.env` gives them one DSN in local development.

## Cost estimates

Set `MONITORING_PRICING_JSON` to a JSON object keyed by `provider/model`, for example `{"google/gemini-example":{"inputPerMillionTokensUsd":1,"outputPerMillionTokensUsd":2}}`. The supported keys are `inputPerMillionTokensUsd`, `outputPerMillionTokensUsd`, and `audioPerMinuteUsd`. Set real rates from your provider agreement. Unpriced usage produces no cost sample. Estimates are aggregated by provider and model in Prometheus and per conversation in a histogram; they are not provider invoices. The cost dashboard shows no cost data until rates are set.

## What the panels measure

`voice_stage_duration_seconds` contains LiveKit end-of-utterance, transcription delay, STT (nonstreaming only), LLM generation, LLM time to first token, TTS generation, and TTS time to first byte. `end_of_speech_to_agent_speaking` uses a monotonic clock from LiveKit's user speech-end state to its agent speaking state. It is an agent response proxy, not client playback latency. Network packet loss, jitter, round-trip time, delivered audio, and playback start are not exposed by the current server-side integration. Those panels are omitted until client WebRTC stats and playback acknowledgments exist.

The worker exports turn outcomes, provider requests, tokens, tool results, empty transcriptions, transcription timeouts, false interruptions, active sessions, capacity, process CPU and memory, estimated costs, and unexpected room disconnects. The orchestrator exports connected workers and assignment latency. The server exports HTTP counts, durations, and conversation starts. Instrumented database operations expose durations and failures. The Neon HTTP client has no local connection pool to measure. Prometheus labels never contain conversation, turn, user, worker, or trace IDs. The server hashes user IDs before adding them to trace spans. Search Langfuse by conversation ID or trace ID to inspect a specific operation.

Grafana alert rules cover sustained response latency, provider failures, worker availability, capacity, database latency, audio disconnections, and estimated daily cost. Edit the thresholds in `grafana/provisioning/alerting/rules.json` or change the generator and rerun `python infrastructure/monitoring/generate-dashboards.py`. A provisioned email contact point groups related alerts. Set `GRAFANA_ALERT_EMAIL`, `GRAFANA_SMTP_ENABLED=true`, `GRAFANA_SMTP_HOST`, and the SMTP credentials in `infrastructure/monitoring/.env` to deliver them. The default `admin@localhost` address is only a placeholder. Send a test notification in Grafana after supplying a real destination. Delivery cannot be verified without one.

## Checks

Run `bun run --cwd packages/monitoring test`, `bun run build`, and `docker compose -f infrastructure/monitoring/docker-compose.yml config --no-interpolate --quiet`. After starting the services, open Prometheus Targets and confirm each target is UP. Start a voice conversation, check that the latency histograms and token counters gain samples, then inspect its Langfuse trace. Use a Sentry test DSN to capture a deliberate test exception. Test an alert by lowering one threshold temporarily and confirming notification delivery.
