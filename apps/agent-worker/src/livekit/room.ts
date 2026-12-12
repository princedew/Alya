import { Room } from "@livekit/rtc-node";
import { AccessToken, RoomServiceClient } from "livekit-server-sdk";
import { config } from "../config.js";

const rooms = new RoomServiceClient(
  config.LIVEKIT_URL.replace(/^wss:/, "https:").replace(/^ws:/, "http:"),
  config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET,
);

export async function deleteLiveKitRoom(roomName: string): Promise<void> {
  await rooms.deleteRoom(roomName);
}

export async function connectToLiveKitRoom(roomName: string, jobId: string): Promise<Room> {
  const token = new AccessToken(config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET, {
    identity: `agent-${jobId}`,
    ttl: "1h",
  });
  token.addGrant({ roomJoin: true, room: roomName, canPublish: true, canSubscribe: true });
  const room = new Room();
  await room.connect(config.LIVEKIT_URL, await token.toJwt());
  if (room.name !== roomName) {
    await room.disconnect();
    throw new Error(`Joined unexpected LiveKit room: ${room.name}`);
  }
  return room;
}
