import { useEffect, useRef, useState } from "react";

import type { InputEvent } from "@/utils/input";

type PeerId = string;

export function useGuestWebRTC(params: {
  peerId: PeerId;
  hostPeerId: PeerId | null;
  sendSignal: (msg: unknown) => boolean;
}) {
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const dcRef = useRef<RTCDataChannel | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const sendSignalRef = useRef(params.sendSignal);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [state, setState] = useState<"idle" | "connecting" | "connected" | "error">("idle");
  const [inputChannelState, setInputChannelState] = useState<RTCDataChannelState | "none">("none");

  useEffect(() => {
    sendSignalRef.current = params.sendSignal;
  }, [params.sendSignal]);

  useEffect(() => {
    if (!params.hostPeerId) return;

    const pc = new RTCPeerConnection({
      iceServers: [{ urls: ["stun:stun.l.google.com:19302"] }],
    });
    pcRef.current = pc;
    setState("connecting");

    pc.addTransceiver("video", { direction: "recvonly" });
    pc.addTransceiver("audio", { direction: "recvonly" });

    const dc = pc.createDataChannel("input", { ordered: true });
    dcRef.current = dc;
    setInputChannelState(dc.readyState);

    dc.onopen = () => setInputChannelState("open");
    dc.onclose = () => setInputChannelState("closed");
    dc.onerror = () => setInputChannelState(dc.readyState);

    pc.onicecandidate = (evt) => {
      if (!evt.candidate) return;
      sendSignalRef.current({
        type: "ice",
        roomId: "",
        from: params.peerId,
        to: params.hostPeerId,
        candidate: evt.candidate.toJSON(),
      });
    };

    pc.ontrack = (evt) => {
      const incoming = evt.streams[0] ?? null;
      if (incoming) {
        remoteStreamRef.current = incoming;
        setRemoteStream(incoming);
        return;
      }
      const existing = remoteStreamRef.current ?? new MediaStream();
      existing.addTrack(evt.track);
      remoteStreamRef.current = existing;
      setRemoteStream(existing);
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "connected") setState("connected");
      if (pc.connectionState === "failed" || pc.connectionState === "disconnected") setState("error");
    };

    (async () => {
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        sendSignalRef.current({
          type: "offer",
          roomId: "",
          from: params.peerId,
          to: params.hostPeerId,
          sdp: offer,
        });
      } catch {
        setState("error");
      }
    })();

    return () => {
      try {
        dc.close();
      } catch (e) {
        void e;
      }
      try {
        pc.close();
      } catch (e) {
        void e;
      }
      pcRef.current = null;
      dcRef.current = null;
      remoteStreamRef.current = null;
      setRemoteStream(null);
      setState("idle");
      setInputChannelState("none");
    };
  }, [params.hostPeerId, params.peerId]);

  const handleAnswer = async (answer: RTCSessionDescriptionInit) => {
    const pc = pcRef.current;
    if (!pc) return;
    await pc.setRemoteDescription(answer);
  };

  const handleOffer = async (offer: RTCSessionDescriptionInit) => {
    const pc = pcRef.current;
    if (!pc) return;
    if (!params.hostPeerId) return;
    await pc.setRemoteDescription(offer);
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    sendSignalRef.current({
      type: "answer",
      roomId: "",
      from: params.peerId,
      to: params.hostPeerId,
      sdp: answer,
    });
  };

  const handleIce = async (candidate: RTCIceCandidateInit) => {
    const pc = pcRef.current;
    if (!pc) return;
    await pc.addIceCandidate(candidate);
  };

  const sendInput = (evt: InputEvent) => {
    const dc = dcRef.current;
    if (!dc || dc.readyState !== "open") return false;
    dc.send(JSON.stringify(evt));
    return true;
  };

  return { remoteStream, state, inputChannelState, handleAnswer, handleOffer, handleIce, sendInput };
}
