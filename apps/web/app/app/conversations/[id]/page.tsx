import type { Metadata } from "next";
import VoiceRoom from "./voice-room";

export const metadata: Metadata = { title: "Live conversation | Vela" };
export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <VoiceRoom id={id} />;
}
