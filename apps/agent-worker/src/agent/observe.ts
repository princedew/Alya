import { randomUUID } from "node:crypto";
import { AgentSessionEventTypes, type AgentSession } from "@livekit/agents";
import { audioInterruptions, captureError, extractContext, log, observeStage, providerRequests, providerTokens, qualityEvents, recordEstimatedCost, recordGeneration, recordPipelineSpan, toolCalls, voiceTurns, withSpan } from "@voice-agent/monitoring";

/** LiveKit emits provider measurements after each operation; no transcript or audio is exported. */
export function observeSession(session: AgentSession, conversationId: string, addCost: (amount: number) => void, carrier: Record<string, string>, models: { stt: string; llm: string; tts: string }): void {
  let turnId: string | undefined;
  let endOfSpeech: number | undefined;
  let agentSpeaking = false;
  let respondingTurn = false;
  let turnRecorded = false;
  session.on(AgentSessionEventTypes.UserStateChanged, (event) => {
    if (event.newState === "speaking") {
      if (agentSpeaking && respondingTurn && !turnRecorded) {
        audioInterruptions.inc(); voiceTurns.inc({ outcome: "interrupted" }); turnRecorded = true;
      }
      if (endOfSpeech !== undefined && !turnRecorded) { voiceTurns.inc({ outcome: "interrupted" }); turnRecorded = true; }
      turnId = randomUUID(); endOfSpeech = undefined; respondingTurn = false; turnRecorded = false;
    } else if (event.oldState === "speaking") {
      endOfSpeech = performance.now();
    }
  });
  session.on(AgentSessionEventTypes.AgentStateChanged, (event) => {
    agentSpeaking = event.newState === "speaking";
    if (event.newState === "speaking" && endOfSpeech !== undefined) {
      observeStage("end_of_speech_to_agent_speaking", performance.now() - endOfSpeech);
      respondingTurn = true; endOfSpeech = undefined;
      void withSpan("voice.turn.response", async (span) => {
        span.setAttribute("conversation.id", conversationId);
        if (turnId) span.setAttribute("turn.id", turnId);
      }, extractContext(carrier)).catch(() => undefined);
    }
    if (event.oldState === "speaking" && event.newState !== "speaking" && respondingTurn && !turnRecorded) {
      voiceTurns.inc({ outcome: "completed" }); turnRecorded = true;
    }
  });
  session.on(AgentSessionEventTypes.MetricsCollected, ({ metrics }) => {
    const provider = "google";
    const fallback = metrics.type === "stt_metrics" ? models.stt : metrics.type === "tts_metrics" ? models.tts : models.llm;
    const model = "metadata" in metrics ? (metrics.metadata?.modelName ?? fallback) : fallback;
    switch (metrics.type) {
      case "eou_metrics":
        observeStage("end_of_utterance", metrics.endOfUtteranceDelayMs);
        observeStage("transcription_delay", metrics.transcriptionDelayMs);
        break;
      case "stt_metrics":
        if (!metrics.streamed) observeStage("stt", metrics.durationMs, provider, model);
        if (!metrics.streamed) recordPipelineSpan({ stage: "stt", conversationId, turnId, provider, model, durationMs: metrics.durationMs }, carrier);
        providerRequests.inc({ stage: "stt", provider, model, result: "success" });
        addCost(recordEstimatedCost("stt", provider, model, { audioDurationMs: metrics.audioDurationMs }) ?? 0);
        break;
      case "llm_metrics":
        observeStage("llm_generation", metrics.durationMs, provider, model);
        observeStage("llm_ttft", metrics.ttftMs, provider, model);
        providerRequests.inc({ stage: "llm", provider, model, result: metrics.cancelled ? "cancelled" : "success" });
        if (metrics.promptTokens > 0) providerTokens.inc({ provider, model, direction: "input" }, metrics.promptTokens);
        if (metrics.completionTokens > 0) providerTokens.inc({ provider, model, direction: "output" }, metrics.completionTokens);
        recordGeneration({ conversationId, turnId, provider, model, durationMs: metrics.durationMs,
          inputTokens: metrics.promptTokens, outputTokens: metrics.completionTokens, cancelled: metrics.cancelled }, carrier);
        addCost(recordEstimatedCost("llm", provider, model, { inputTokens: metrics.promptTokens, outputTokens: metrics.completionTokens }) ?? 0);
        break;
      case "tts_metrics":
        observeStage("tts_generation", metrics.durationMs, provider, model);
        recordPipelineSpan({ stage: "tts", conversationId, turnId, provider, model, durationMs: metrics.durationMs, failed: metrics.cancelled }, carrier);
        observeStage("tts_ttfb", metrics.ttfbMs, provider, model);
        providerRequests.inc({ stage: "tts", provider, model, result: metrics.cancelled ? "cancelled" : "success" });
        addCost(recordEstimatedCost("tts", provider, model, { audioDurationMs: metrics.audioDurationMs }) ?? 0);
        break;
    }
  });
  session.on(AgentSessionEventTypes.FunctionToolsExecuted, (event) => {
    for (const output of event.functionCallOutputs) {
      toolCalls.inc({ result: output.isError ? "failure" : "success" });
      recordPipelineSpan({ stage: "tool", conversationId, turnId, durationMs: 0, failed: output.isError }, carrier);
    }
  });
  session.on(AgentSessionEventTypes.UserInputTranscribed, (event) => {
    if (event.isFinal && !event.transcript.trim()) qualityEvents.inc({ event: "empty_transcription" });
  });
  session.on(AgentSessionEventTypes.UserTranscriptionTimeout, () => qualityEvents.inc({ event: "transcription_timeout" }));
  session.on(AgentSessionEventTypes.AgentFalseInterruption, () => qualityEvents.inc({ event: "false_interruption" }));
  session.on(AgentSessionEventTypes.Error, (event) => {
    const stage = event.error.type === "stt_error" ? "stt" : event.error.type === "llm_error" ? "llm" : event.error.type === "tts_error" ? "tts" : undefined;
    if (stage) providerRequests.inc({ stage, provider: "google", model: "unknown", result: "error" in event.error && /timeout/i.test(event.error.error.name) ? "timeout" : "failure" });
    captureError(event.error, stage ? `${stage}.provider.failed` : "agent.session.failed");
    if ((endOfSpeech !== undefined || respondingTurn) && !turnRecorded) {
      voiceTurns.inc({ outcome: "failed" }); turnRecorded = true; endOfSpeech = undefined;
    }
    log("error", "agent.session.error", { conversationId, turnId, errorType: event.error.type });
  });
}
