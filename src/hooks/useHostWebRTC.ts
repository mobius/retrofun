import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { InputEvent } from "@/utils/input";

type PeerId = string;

type PeerConn = {
  pc: RTCPeerConnection;
  dc: RTCDataChannel | null;
  videoSender: RTCRtpSender;
  audioSender: RTCRtpSender;
};

export function useHostWebRTC(params: {
  peerId: PeerId;
  stream: MediaStream | null;
  sendSignal: (msg: unknown) => boolean;
  onInput: (evt: InputEvent) => void;
}) {
  const { onInput, peerId: selfPeerId, sendSignal, stream } = params;
  const peersRef = useRef<Map<PeerId, PeerConn>>(new Map());
  const [peerCount, setPeerCount] = useState(0);

  const iceServers = useMemo(() => [{ urls: ["stun:stun.l.google.com:19302"] }], []);

  const ensurePeer = useCallback(
    (peerId: PeerId) => {
      const existing = peersRef.current.get(peerId);
      if (existing) return existing;

      const pc = new RTCPeerConnection({ iceServers });

      const videoTransceiver = pc.addTransceiver("video", { direction: "sendonly" });
      const audioTransceiver = pc.addTransceiver("audio", { direction: "sendonly" });

      const conn: PeerConn = { pc, dc: null, videoSender: videoTransceiver.sender, audioSender: audioTransceiver.sender };
      peersRef.current.set(peerId, conn);
      setPeerCount(peersRef.current.size);

      pc.onicecandidate = (evt) => {
        if (!evt.candidate) return;
        sendSignal({
          type: "ice",
          roomId: "",
          from: selfPeerId,
          to: peerId,
          candidate: evt.candidate.toJSON(),
        });
      };

      pc.ondatachannel = (evt) => {
        conn.dc = evt.channel;
        evt.channel.onmessage = (m) => {
          try {
            const parsed = JSON.parse(String(m.data)) as InputEvent;
            onInput(parsed);
          } catch (e) {
            void e;
          }
        };
      };

      if (stream) {
        const v = stream.getVideoTracks()[0] ?? null;
        const a = stream.getAudioTracks()[0] ?? null;
        if (v) conn.videoSender.replaceTrack(v).catch(() => {
        });
        if (a) conn.audioSender.replaceTrack(a).catch(() => {
        });
      }

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "failed" || pc.connectionState === "closed") {
          peersRef.current.delete(peerId);
          setPeerCount(peersRef.current.size);
        }
      };

      return conn;
    },
    [iceServers, onInput, selfPeerId, sendSignal, stream]
  );

  const handleOffer = useCallback(
    async (fromPeerId: PeerId, offer: RTCSessionDescriptionInit) => {
      const conn = ensurePeer(fromPeerId);
      await conn.pc.setRemoteDescription(offer);
      const answer = await conn.pc.createAnswer();
      await conn.pc.setLocalDescription(answer);
      sendSignal({ type: "answer", roomId: "", from: selfPeerId, to: fromPeerId, sdp: answer });
    },
    [ensurePeer, selfPeerId, sendSignal, stream]
  );

  const handleAnswer = useCallback(async (fromPeerId: PeerId, answer: RTCSessionDescriptionInit) => {
    const conn = peersRef.current.get(fromPeerId);
    if (!conn) return;
    await conn.pc.setRemoteDescription(answer);
  }, []);

  const handleIce = useCallback(async (fromPeerId: PeerId, candidate: RTCIceCandidateInit) => {
    const conn = peersRef.current.get(fromPeerId);
    if (!conn) return;
    await conn.pc.addIceCandidate(candidate);
  }, []);

  useEffect(() => {
    if (!stream) return;
    const v = stream.getVideoTracks()[0] ?? null;
    const a = stream.getAudioTracks()[0] ?? null;

    for (const [peerId, conn] of peersRef.current.entries()) {
      if (v) conn.videoSender.replaceTrack(v).catch(() => {
      });
      if (a) conn.audioSender.replaceTrack(a).catch(() => {
      });
      conn.pc
        .createOffer()
        .then(async (offer) => {
          await conn.pc.setLocalDescription(offer);
          sendSignal({ type: "offer", roomId: "", from: selfPeerId, to: peerId, sdp: offer });
        })
        .catch(() => {
        });
    }
  }, [sendSignal, selfPeerId, stream]);

  const dropPeer = useCallback((peerId: PeerId) => {
    const conn = peersRef.current.get(peerId);
    if (!conn) return;
    try {
      conn.pc.close();
    } catch (e) {
      void e;
    }
    peersRef.current.delete(peerId);
    setPeerCount(peersRef.current.size);
  }, []);

  return { peerCount, handleOffer, handleAnswer, handleIce, dropPeer };
}
