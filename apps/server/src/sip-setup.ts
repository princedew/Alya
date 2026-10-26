import "dotenv/config";
import { SipClient } from "livekit-server-sdk";

const {
  LIVEKIT_URL,
  LIVEKIT_API_KEY,
  LIVEKIT_API_SECRET,
  EXOTEL_VIRTUAL_NUMBER,
} = process.env;

if (
  !LIVEKIT_URL ||
  !LIVEKIT_API_KEY ||
  !LIVEKIT_API_SECRET ||
  !EXOTEL_VIRTUAL_NUMBER
) {
  throw new Error("Missing required environment variables");
}

const sipUrl = LIVEKIT_URL.replace(/^ws/, "http");

const sipClient = new SipClient(
  sipUrl,
  LIVEKIT_API_KEY,
  LIVEKIT_API_SECRET,
);

async function setupSip() {
  // Create this trunk once and reuse it.
  const trunk = await sipClient.createSipInboundTrunk(
    "Exotel inbound trunk",
    [EXOTEL_VIRTUAL_NUMBER],
  );

  console.log("Created inbound trunk:", trunk.sipTrunkId);

  // Every inbound call gets its own room.
  const dispatchRule = await sipClient.createSipDispatchRule(
    {
      type: "individual",
      roomPrefix: "shop-call-",
    },
    {
      name: "Shop AI inbound calls",
      trunkIds: [trunk.sipTrunkId],
    },
  );

  console.log("Created dispatch rule:", dispatchRule.sipDispatchRuleId);
}

setupSip().catch((error) => {
  console.error("SIP setup failed:", error);
  process.exitCode = 1;
});