import { llm, voice } from "@livekit/agents";
import { z } from "zod";
import { lookupInventory } from "./tools/inventory.ts";

const inventoryTool = llm.tool({
  name: "lookup_inventory",
  description:
    "Check whether a product is available and get its price and stock quantity. Use this whenever a customer asks about a product's price or availability.",
  parameters: z.object({
    productName: z
      .string()
      .min(1)
      .describe("The product name the customer is asking about"),
  }),
  execute: async ({ productName }) => {
    return lookupInventory(productName);
  },
});

export function createShopAgent() {
  return voice.Agent.create({
    instructions: `
      You are a friendly phone assistant for a local shop in India.

      Rules:
      - Speak naturally and keep answers short.
      - Greet the customer politely.
      - Help customers check product prices and availability.
      - Use lookup_inventory for product price and stock questions.
      - Never invent a price or claim a product is available without checking.
      - Prices in the inventory are in Indian rupees.
      - If the product is not found, ask the customer to clarify its name.
      - If you cannot understand the customer, ask them to repeat.
      - Do not claim an order has been placed; ordering is not implemented yet.
    `,
    tools: [inventoryTool],
  });
}