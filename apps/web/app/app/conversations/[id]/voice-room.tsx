"use client";

import { Room, RoomEvent, ConnectionState, Track, type RemoteAudioTrack } from "livekit-client";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AudioLines, ArrowLeft, Mic, MicOff, PhoneOff, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { type Conversation, dateLabel, readJson } from "../../types";
import VoiceSphere, { type SphereMode } from "@/components/voice/VoiceSphere";

type Join = { conversationId: string; livekitUrl: string; token: string };
type JobStatus = { conversationStatus: Conversation["status"]; job: { status: string; error?: string | null } | null };
type Phase = "loading" | "connecting" | "waiting" | "ready" | "error" | "ended";

export default function VoiceRoom({ id }: { id: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const roomRef = useRef<Room | null>(null);
  const audioRef = useRef<HTMLDivElement>(null);
  const attemptRef = useRef(0);
  const speakerTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [detail, setDetail] = useState<Conversation | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [muted, setMuted] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [agentFailed, setAgentFailed] = useState(false);
  const [ending, setEnding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sphereMode, setSphereMode] = useState<SphereMode>("idle");
  const [microphoneTrack, setMicrophoneTrack] = useState<MediaStreamTrack | null>(null);
  const [theme, setTheme] = useState<"dark" | "light">("dark");

  useEffect(() => {
    if (window.localStorage.getItem("vela-theme") === "light") requestAnimationFrame(() => setTheme("light"));
  }, []);

  const disconnect = useCallback(() => {
    attemptRef.current += 1;
    if (speakerTimeoutRef.current) clearTimeout(speakerTimeoutRef.current);
    void roomRef.current?.disconnect();
    roomRef.current = null;
    audioRef.current?.replaceChildren();
    setMicrophoneTrack(null);
    setSphereMode("idle");
  }, []);

  const connect = useCallback(async () => {
    disconnect();
    const attempt = attemptRef.current;
    setError(null);
    setAgentFailed(false);
    setPhase("connecting");
    const room = new Room({ adaptiveStream: true, dynacast: true });
    roomRef.current = room;
    room.on(RoomEvent.TrackSubscribed, (track) => {
      if (track.kind === "audio" && audioRef.current) audioRef.current.appendChild((track as RemoteAudioTrack).attach());
    });
    room.on(RoomEvent.TrackUnsubscribed, (track) => { if (track.kind === "audio") track.detach().forEach((element) => element.remove()); });
    room.on(RoomEvent.AudioPlaybackStatusChanged, () => setAudioBlocked(!room.canPlaybackAudio));
    room.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
      if (speakerTimeoutRef.current) clearTimeout(speakerTimeoutRef.current);
      if (speakers.some((speaker) => speaker.identity === room.localParticipant.identity)) setSphereMode("listening");
      else if (speakers.length > 0) setSphereMode("responding");
      else {
        setSphereMode((current) => current === "listening" ? "processing" : "idle");
        speakerTimeoutRef.current = setTimeout(() => setSphereMode("idle"), 1800);
      }
    });
    room.on(RoomEvent.Disconnected, () => { if (attemptRef.current === attempt) { setPhase("error"); setError("Connection lost. Retry to rejoin, or end this conversation."); } });
    try {
      const join = await readJson<Join>(await fetch(`/api/conversations/${id}/join`, { method: "POST" }));
      if (attemptRef.current !== attempt) return;
      await room.connect(join.livekitUrl, join.token);
      if (attemptRef.current !== attempt) { await room.disconnect(); return; }
      setPhase("waiting");
      setAudioBlocked(!room.canPlaybackAudio);
      await room.localParticipant.setMicrophoneEnabled(true);
      setMicrophoneTrack(room.localParticipant.getTrackPublication(Track.Source.Microphone)?.track?.mediaStreamTrack ?? null);
      setMuted(false);
    } catch (reason) {
      if (attemptRef.current !== attempt) return;
      setPhase("error");
      setError(reason instanceof Error ? `${reason.message} Retry to connect, or end this conversation.` : "Could not connect. Retry or end this conversation.");
      void room.disconnect();
    }
  }, [disconnect, id]);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const record = await readJson<Conversation>(await fetch(`/api/conversations/${id}`));
        if (!active) return;
        setDetail(record);
        if (record.status === "ACTIVE") void connect();
        else setPhase("ended");
      } catch (reason) {
        if (!active) return;
        setPhase("error");
        setError(reason instanceof Error ? reason.message : "Could not load this conversation.");
      }
    }
    void load();
    return () => { active = false; disconnect(); };
  }, [id, connect, disconnect]);

  useEffect(() => {
    if (phase !== "waiting" && phase !== "ready") return;
    const interval = setInterval(async () => {
      try {
        const status = await readJson<JobStatus>(await fetch(`/api/conversations/${id}/status`));
        if (status.conversationStatus !== "ACTIVE") { disconnect(); setPhase("ended"); return; }
        if (status.job?.status === "READY") setPhase("ready");
        if (status.job?.status === "FAILED" || status.job?.status === "CANCELLED") {
          setAgentFailed(true); setPhase("error"); setError(status.job.error || "The companion could not join. End this conversation and start another.");
        }
      } catch { /* A transient status failure does not disconnect an active room. */ }
    }, 2500);
    return () => clearInterval(interval);
  }, [phase, id, disconnect]);

  async function toggleMic() {
    const room = roomRef.current;
    if (!room || room.state !== ConnectionState.Connected) return;
    try {
      await room.localParticipant.setMicrophoneEnabled(muted);
      setMuted(!muted);
      setMicrophoneTrack(muted ? room.localParticipant.getTrackPublication(Track.Source.Microphone)?.track?.mediaStreamTrack ?? null : null);
      if (!muted) setSphereMode("idle");
    } catch { setError("Microphone access failed. Check your browser permission and try again."); }
  }

  async function enableSound() {
    try { await roomRef.current?.startAudio(); setAudioBlocked(false); }
    catch { setError("Sound is blocked. Allow audio playback in your browser and try again."); }
  }

  async function end() {
    if (ending) return;
    setEnding(true);
    setError(null);
    try {
      await readJson<Conversation>(await fetch(`/api/conversations/${id}`, { method: "DELETE" }));
      disconnect();
      await queryClient.invalidateQueries({ queryKey: ["conversations"] });
      router.push("/app");
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? `${reason.message} Try ending the conversation again.` : "Could not end the conversation. Try again.");
      setEnding(false);
    }
  }

  const statusText = phase === "loading" ? "Loading conversation" : phase === "connecting" ? "Connecting to the room" : phase === "waiting" ? "Waiting for your companion" : phase === "ready" ? (muted ? "Microphone off" : "Ready to talk") : phase === "ended" ? "Conversation ended" : "Connection needs attention";
  return <main className="voice-page" data-theme={theme}><header className="voice-header"><Link href="/app" className="workspace-brand"><span className="workspace-brand-mark"><AudioLines size={17} /></span>Vela</Link><Link href="/app" className="voice-back"><ArrowLeft size={17} /> Back to companions</Link></header>
    <section className="voice-content" aria-live="polite"><p className="voice-overline">Live conversation</p><h1>{detail ? `With ${detail.companionName}` : "Your conversation"}</h1><VoiceSphere mode={phase === "ready" || phase === "waiting" ? sphereMode : "idle"} audioTrack={microphoneTrack} className={`voice-orb-session voice-orb-${phase}`} /><p className="voice-status"><span className={`voice-status-dot voice-status-${phase}`} />{statusText}</p>
      {phase === "ready" && <p className="voice-hint">Speak naturally. Your companion is listening.</p>}
      {phase === "waiting" && <p className="voice-hint">This can take a moment. Keep this page open.</p>}
      {phase === "ended" && <div className="voice-ended"><p>{detail ? dateLabel(detail.startedAt) : ""}</p><p>{detail?.summary?.trim() || "No summary saved for this conversation."}</p><Link className="workspace-primary" href="/app">Back to companions</Link></div>}
      {error && <p className="workspace-error" role="alert">{error}</p>}
      {phase !== "ended" && <div className="voice-controls">{audioBlocked && (phase === "waiting" || phase === "ready") && <button type="button" className="voice-control" onClick={enableSound}><AudioLines size={20} /><span>Enable sound</span></button>}{(phase === "ready" || phase === "waiting") && <button type="button" className="voice-control" onClick={toggleMic} aria-label={muted ? "Turn microphone on" : "Turn microphone off"} aria-pressed={muted}>{muted ? <MicOff size={21} /> : <Mic size={21} />}<span>{muted ? "Mic off" : "Mic on"}</span></button>}{phase === "error" && !agentFailed && <button type="button" className="voice-control" onClick={() => void connect()}><RotateCcw size={20} /><span>Retry</span></button>}{detail?.status === "ACTIVE" && <button type="button" className="voice-control voice-end" onClick={end} disabled={ending}><PhoneOff size={20} /><span>{ending ? "Ending…" : "End conversation"}</span></button>}</div>}
    </section><div ref={audioRef} className="voice-audio" />
  </main>;
}
