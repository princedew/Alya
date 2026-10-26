import "dotenv/config";

import {
  cli,
  defineAgent,
  inference,
  voice,
  ServerOptions,
} from "@livekit/agents";

import { fileURLToPath } from "node:url";
import { createShopAgent } from "./shop-agent.ts";

export default defineAgent({
  entry: async (ctx) => {
    const session = new voice.AgentSession({
      stt: new inference.STT({
        model: "deepgram/nova-3",
        language: "en",
      }),

      llm: new inference.LLM({
        model: "openai/gpt-4.1-mini",
      }),

      tts: new inference.TTS({
        model: "cartesia/sonic-3",
        voice: "9626c31c-bec5-4cca-baa8-f8ba9e84c8bc",
      }),
    });

    await session.start({
      agent: createShopAgent(),
      room: ctx.room,
    });

    await ctx.connect();

    await session.generateReply({
      instructions:
        "Greet the customer as the shop's assistant and ask how you can help.",
    });
  },
});

cli.runApp(
  new ServerOptions({
    agent: fileURLToPath(import.meta.url),
    agentName: process.env.LIVEKIT_AGENT_NAME ?? "shop-voice-agent",
  }),
);
