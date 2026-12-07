import { Agent, AgentSession } from "@livekit/agents";
import * as openai from "@livekit/agents-plugin-openai";
import type { companion } from "@voice-agent/db/schema";
import { z } from "zod";
import { config } from "../config.js";

type Companion = typeof companion.$inferSelect;

export function createAgentSession(companionRecord: Companion): { agent: Agent; session: AgentSession } {
  const instructions = [companionRecord.systemPrompt, `Your name is ${companionRecord.name}.`,
    `Communication style: ${companionRecord.communicationStyle}.`, companionRecord.nature].join("\n\n");
  const voice = z.enum(["alloy", "ash", "ballad", "coral", "echo", "fable", "nova", "onyx", "sage", "shimmer"])
    .parse(companionRecord.voiceConfig.voice ?? config.OPENAI_TTS_VOICE);
  const agent = new Agent({ instructions });
  const session = new AgentSession({
    stt: new openai.STT({ apiKey: config.OPENAI_API_KEY, model: companionRecord.voiceConfig.sttModel ?? config.OPENAI_STT_MODEL }),
    llm: new openai.LLM({ apiKey: config.OPENAI_API_KEY, model: companionRecord.voiceConfig.llmModel ?? config.OPENAI_LLM_MODEL }),
    tts: new openai.TTS({ apiKey: config.OPENAI_API_KEY, model: companionRecord.voiceConfig.ttsModel ?? config.OPENAI_TTS_MODEL,
      voice }),
  });
  return { agent, session };
}
