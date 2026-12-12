import { z } from "zod";
import { estimatedCost } from "./metrics.js";

const price = z.object({ inputPerMillionTokensUsd: z.number().nonnegative().optional(), outputPerMillionTokensUsd: z.number().nonnegative().optional(), audioPerMinuteUsd: z.number().nonnegative().optional() });
const pricingSchema = z.record(z.string(), price);
let pricing: z.infer<typeof pricingSchema> = {};
export function configurePricing(json?: string): void {
  if (!json) return;
  try { pricing = pricingSchema.parse(JSON.parse(json)); } catch { pricing = {}; }
}
export function recordEstimatedCost(stage: "llm" | "stt" | "tts", provider: string, model: string, usage: { inputTokens?: number; outputTokens?: number; audioDurationMs?: number }): number | undefined {
  const rate = pricing[`${provider}/${model}`];
  if (!rate) return undefined;
  let amount = 0;
  let covered = false;
  if (usage.inputTokens !== undefined && Number.isFinite(usage.inputTokens) && usage.inputTokens >= 0 && rate.inputPerMillionTokensUsd !== undefined) { amount += usage.inputTokens * rate.inputPerMillionTokensUsd / 1_000_000; covered = true; }
  if (usage.outputTokens !== undefined && Number.isFinite(usage.outputTokens) && usage.outputTokens >= 0 && rate.outputPerMillionTokensUsd !== undefined) { amount += usage.outputTokens * rate.outputPerMillionTokensUsd / 1_000_000; covered = true; }
  if (usage.audioDurationMs !== undefined && Number.isFinite(usage.audioDurationMs) && usage.audioDurationMs >= 0 && rate.audioPerMinuteUsd !== undefined) { amount += usage.audioDurationMs * rate.audioPerMinuteUsd / 60_000; covered = true; }
  if (!covered) return undefined;
  if (amount > 0) estimatedCost.inc({ stage, provider, model }, amount);
  return amount;
}
