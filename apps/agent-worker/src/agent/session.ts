import { Agent, AgentSession } from "@livekit/agents";
import * as google from "@livekit/agents-plugin-google";
import type { companion } from "@voice-agent/db/schema";
import { config } from "../config.js";

type Companion = typeof companion.$inferSelect;
const legacyVoices: Record<string, string> = {
  alloy: "Kore", ash: "Charon", ballad: "Aoede", coral: "Puck", echo: "Iapetus",
  fable: "Leda", nova: "Zephyr", onyx: "Orus", sage: "Kore", shimmer: "Aoede",
};

export function createAgentSession(companionRecord: Companion): { agent: Agent; session: AgentSession } {
  const instructions = [companionRecord.systemPrompt, `Your name is ${companionRecord.name}.`,
    `Communication style: ${companionRecord.communicationStyle}.`, companionRecord.nature].join("\n\n");
  const requestedVoice = companionRecord.voiceConfig.voice ?? config.GEMINI_TTS_VOICE;
  const voice = legacyVoices[requestedVoice] ?? requestedVoice;
  const requestedModel = companionRecord.voiceConfig.llmModel;
  const geminiModel = requestedModel?.startsWith("gemini-") ? requestedModel : config.GEMINI_LLM_MODEL;
  const agent = new Agent({ instructions });
  const session = new AgentSession({
    stt: new google.beta.GeminiSTT({ apiKey: config.GOOGLE_API_KEY, model: companionRecord.voiceConfig.sttModel ?? config.GEMINI_STT_MODEL }),
    llm: new google.LLM({ apiKey: config.GOOGLE_API_KEY, model: geminiModel }),
    tts: new google.beta.TTS({ apiKey: config.GOOGLE_API_KEY, model: companionRecord.voiceConfig.ttsModel ?? config.GEMINI_TTS_MODEL,
      voiceName: voice }),
  });
  return { agent, session };
}
