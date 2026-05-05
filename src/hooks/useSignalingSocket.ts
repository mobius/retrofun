import { useEffect, useMemo, useRef, useState } from "react";

import { supabase } from "@/lib/supabase";

export type Role = "host" | "player" | "viewer";
export type RoomId = string;
export type PeerId = string;

export type SignalMessage =
  | { type: "join"; roomId: RoomId; peerId: PeerId; role: Role }
  | { type: "leave"; roomId: RoomId; peerId: PeerId }
  | { type: "host"; roomId: RoomId; hostPeerId: PeerId | null; to?: PeerId }
  | { type: "seat-claim"; roomId: RoomId; peerId: PeerId; seat: 1 | 2 | 3 | 4 }
  | { type: "seat-release"; roomId: RoomId; peerId: PeerId }
  | { type: "seat-state"; roomId: RoomId; seats: Record<"1" | "2" | "3" | "4", PeerId | null>; to?: PeerId }
  | { type: "peer-joined"; roomId: RoomId; peerId: PeerId; role: Role }
  | { type: "peer-left"; roomId: RoomId; peerId: PeerId }
  | { type: "offer"; roomId: RoomId; from: PeerId; to: PeerId; sdp: RTCSessionDescriptionInit }
  | { type: "answer"; roomId: RoomId; from: PeerId; to: PeerId; sdp: RTCSessionDescriptionInit }
  | { type: "ice"; roomId: RoomId; from: PeerId; to: PeerId; candidate: RTCIceCandidateInit }
  | { type: "error"; message: string };

function getDefaultSignalingUrl() {
  const fromEnv = import.meta.env.VITE_SIGNALING_URL as string | undefined;
  return fromEnv ?? "ws://localhost:5174";
}

function getDefaultSignalingMode() {
  const fromEnv = import.meta.env.VITE_SIGNALING_MODE as string | undefined;
  if (fromEnv === "ws" || fromEnv === "supabase") return fromEnv;
  return import.meta.env.PROD ? "supabase" : "ws";
}

export function useSignalingSocket(params: {
  roomId: RoomId;
  peerId: PeerId;
  role: Role;
  onMessage: (msg: SignalMessage) => void;
}) {
  const mode = useMemo(() => getDefaultSignalingMode(), []);
  const url = useMemo(() => getDefaultSignalingUrl(), []);
  const wsRef = useRef<WebSocket | null>(null);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const onMessageRef = useRef(params.onMessage);
  const [status, setStatus] = useState<"connecting" | "open" | "closed" | "error">("connecting");

  useEffect(() => {
    onMessageRef.current = params.onMessage;
  }, [params.onMessage]);

  useEffect(() => {
    if (!params.roomId) return;

    setStatus("connecting");

    if (mode === "supabase") {
      const channel = supabase.channel(`signal:${params.roomId}`);
      channelRef.current = channel;

      channel.on("broadcast", { event: "signal" }, ({ payload }) => {
        if (!payload || typeof payload !== "object") {
          onMessageRef.current({ type: "error", message: "Invalid signaling payload" });
          return;
        }
        onMessageRef.current(payload as SignalMessage);
      });

      channel.subscribe((st) => {
        if (st === "SUBSCRIBED") {
          setStatus("open");
          void channel.send({
            type: "broadcast",
            event: "signal",
            payload: { type: "join", roomId: params.roomId, peerId: params.peerId, role: params.role } satisfies SignalMessage,
          });
        } else if (st === "CHANNEL_ERROR" || st === "TIMED_OUT") {
          setStatus("error");
        } else if (st === "CLOSED") {
          setStatus("closed");
        }
      });

      return () => {
        void channel.send({
          type: "broadcast",
          event: "signal",
          payload: { type: "leave", roomId: params.roomId, peerId: params.peerId } satisfies SignalMessage,
        });
        supabase.removeChannel(channel);
        channelRef.current = null;
      };
    }

    const ws = new WebSocket(url);
    wsRef.current = ws;

    ws.addEventListener("open", () => {
      setStatus("open");
      ws.send(JSON.stringify({ type: "join", roomId: params.roomId, peerId: params.peerId, role: params.role }));
    });

    ws.addEventListener("message", (evt) => {
      try {
        const msg = JSON.parse(String(evt.data)) as SignalMessage;
        onMessageRef.current(msg);
      } catch {
        onMessageRef.current({ type: "error", message: "Invalid signaling payload" });
      }
    });

    ws.addEventListener("error", () => {
      setStatus("error");
    });

    ws.addEventListener("close", () => {
      setStatus("closed");
    });

    return () => {
      try {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "leave", roomId: params.roomId, peerId: params.peerId }));
        }
      } catch (e) {
        void e;
      }
      ws.close();
      wsRef.current = null;
    };
  }, [mode, url, params.peerId, params.role, params.roomId]);

  const send = (msg: SignalMessage) => {
    if (mode === "supabase") {
      const channel = channelRef.current;
      if (!channel) return false;
      void channel.send({
        type: "broadcast",
        event: "signal",
        payload: msg,
      });
      return true;
    }

    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify(msg));
    return true;
  };

  return { status, send };
}
