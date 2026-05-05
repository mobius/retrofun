import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";

import { Cps1Emulator } from "@/components/Cps1Emulator";
import { useAnonAuth } from "@/hooks/useAnonAuth";
import { useStableId } from "@/hooks/useStableId";
import { useSignalingSocket, type SignalMessage, type Role } from "@/hooks/useSignalingSocket";
import { useGuestWebRTC } from "@/hooks/useGuestWebRTC";
import { useHostWebRTC } from "@/hooks/useHostWebRTC";
import { supabase } from "@/lib/supabase";
import { makeInputEvent, mapKeyboardEventToInputKey, type InputEvent, type Seat } from "@/utils/input";

type RoomRow = {
  id: string;
  name: string;
  game_name: string;
  host_user_id: string;
  status: "waiting" | "playing" | "ended";
  created_at: string;
};

type MemberRow = {
  id: string;
  room_id: string;
  user_id: string;
  role: Role;
  seat: number | null;
  peer_id: string;
  joined_at: string;
};

function seatLabel(seat: number) {
  return `P${seat}`;
}

function toSeat(n: number | null): Seat | null {
  if (n === 1) return 1;
  if (n === 2) return 2;
  if (n === 3) return 3;
  if (n === 4) return 4;
  return null;
}

function useCanvasStream(canvas: HTMLCanvasElement | null) {
  const [stream, setStream] = useState<MediaStream | null>(null);

  useEffect(() => {
    if (!canvas) return;
    const s = canvas.captureStream(30);
    setStream(s);
    return () => {
      for (const t of s.getTracks()) t.stop();
      setStream(null);
    };
  }, [canvas]);

  return stream;
}

function inputKeyToEjsIndex(key: InputEvent["key"]) {
  if (key === "up") return 4;
  if (key === "down") return 5;
  if (key === "left") return 6;
  if (key === "right") return 7;
  if (key === "coin") return 2;
  if (key === "start") return 3;
  if (key === "a") return 8;
  if (key === "b") return 0;
  if (key === "c") return 9;
  if (key === "d") return 1;
  return null;
}

function applyEjsInput(evt: InputEvent) {
  const idx = inputKeyToEjsIndex(evt.key);
  if (idx == null) return false;
  const value = evt.kind === "down" ? 1 : 0;
  const emulator = window.EJS_emulator;
  const gameManager = emulator?.gameManager;
  if (!gameManager || typeof gameManager.simulateInput !== "function") return false;

  const seatIndex = evt.seat - 1;
  if (evt.key === "coin" && seatIndex !== 0) {
    gameManager.simulateInput(0, idx, value);
    gameManager.simulateInput(seatIndex, idx, value);
    return true;
  }

  gameManager.simulateInput(seatIndex, idx, value);
  return true;
}

export default function Room() {
  const params = useParams();
  const roomId = params.id ?? "";
  const [searchParams] = useSearchParams();
  const localMode = searchParams.get("local") === "1";
  const asParam = searchParams.get("as");
  const auth = useAnonAuth();
  const peerId = useStableId("peer");

  const [room, setRoom] = useState<RoomRow | null>(null);
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [localPeerRoles, setLocalPeerRoles] = useState<Record<string, Role>>({});
  const [localSeats, setLocalSeats] = useState<Record<"1" | "2" | "3" | "4", string | null>>({
    1: null,
    2: null,
    3: null,
    4: null,
  });
  const [uiError, setUiError] = useState<string | null>(null);
  const [romFile, setRomFile] = useState<File | null>(null);
  const [role, setRole] = useState<Role>(() => (asParam === "host" || asParam === "player" || asParam === "viewer" ? asParam : "player"));
  const [hostPeerId, setHostPeerId] = useState<string | null>(null);
  const [seat, setSeat] = useState<Seat | null>(null);
  const [inputLog, setInputLog] = useState<Array<InputEvent & { _expireAt: number }>>([]);

  const [captureCanvas, setCaptureCanvas] = useState<HTMLCanvasElement | null>(null);

  const canvasStream = useCanvasStream(captureCanvas);

  const overlayLines = useMemo(() => {
    const head = [`Room: ${room?.name ?? "..."}`, `Role: ${role}`, `Peer: ${peerId.slice(0, 8)}`];
    const tail = inputLog.slice(0, 6).map((e) => `(${e.seat}) ${e.kind} ${e.key}`);
    return [...head, ...tail];
  }, [inputLog, peerId, role, room?.name]);

  const sendSignalWrapperRef = useRef<(msg: unknown) => boolean>(() => false);

  const signaling = useSignalingSocket({
    roomId,
    peerId,
    role,
    onMessage: (m) => {
      onSignal(m);
    },
  });
  sendSignalWrapperRef.current = signaling.send;

  const guest = useGuestWebRTC({
    peerId,
    hostPeerId,
    sendSignal: (msg) => {
      if (!roomId) return false;
      const withRoom = typeof msg === "object" && msg ? { ...(msg as Record<string, unknown>), roomId } : msg;
      return signaling.send(withRoom as SignalMessage);
    },
  });

  const host = useHostWebRTC({
    peerId,
    stream: canvasStream,
    onInput: (evt) => {
      const expireAt = Date.now() + 1000;
      setInputLog((prev) => [{ ...evt, _expireAt: expireAt }, ...prev].slice(0, 30));
      applyEjsInput(evt);
    },
    sendSignal: (msg) => {
      if (!roomId) return false;
      const withRoom = typeof msg === "object" && msg ? { ...(msg as Record<string, unknown>), roomId } : msg;
      return signaling.send(withRoom as SignalMessage);
    },
  });

  useEffect(() => {
    const t = setInterval(() => {
      const now = Date.now();
      setInputLog((prev) => {
        if (prev.length === 0) return prev;
        const next = prev.filter((e) => e._expireAt > now);
        return next.length === prev.length ? prev : next;
      });
    }, 100);
    return () => {
      clearInterval(t);
    };
  }, []);

  function onSignal(msg: SignalMessage) {
    if (msg.type === "error") {
      setUiError(msg.message);
      return;
    }

    if (msg.type === "join") {
      if (role === "host" && msg.peerId !== peerId) {
        signaling.send({ type: "host", roomId, hostPeerId: peerId, to: msg.peerId });
        if (localMode) {
          signaling.send({ type: "seat-state", roomId, seats: localSeats, to: msg.peerId });
        }
      }

      if (localMode) {
        setLocalPeerRoles((prev) => ({ ...prev, [msg.peerId]: msg.role }));
      }
      return;
    }

    if (msg.type === "host") {
      if (msg.to && msg.to !== peerId) return;
      setHostPeerId(msg.hostPeerId);
      return;
    }

    if (msg.type === "seat-state") {
      if (msg.to && msg.to !== peerId) return;
      if (!localMode) return;
      setLocalSeats(msg.seats);
      const mySeatKey = Object.entries(msg.seats).find(([, v]) => v === peerId)?.[0] ?? null;
      const mySeatNum = mySeatKey ? Number(mySeatKey) : null;
      const mySeat = toSeat(mySeatNum);
      if (role === "host") {
        setSeat(1);
      } else {
        setSeat(mySeat);
      }
      return;
    }

    if (msg.type === "seat-claim") {
      if (!localMode) return;
      if (role !== "host") return;
      if (msg.seat === 1) return;
      setLocalSeats((prev) => {
        const currentHolder = prev[String(msg.seat) as "1" | "2" | "3" | "4"];
        if (currentHolder && currentHolder !== msg.peerId) return prev;

        const next: Record<"1" | "2" | "3" | "4", string | null> = { ...prev };
        for (const k of ["2", "3", "4"] as const) {
          if (next[k] === msg.peerId) next[k] = null;
        }
        next[String(msg.seat) as "1" | "2" | "3" | "4"] = msg.peerId;

        signaling.send({ type: "seat-state", roomId, seats: next });
        return next;
      });
      return;
    }

    if (msg.type === "seat-release") {
      if (!localMode) return;
      if (role !== "host") return;
      setLocalSeats((prev) => {
        const next: Record<"1" | "2" | "3" | "4", string | null> = { ...prev };
        for (const k of ["2", "3", "4"] as const) {
          if (next[k] === msg.peerId) next[k] = null;
        }
        signaling.send({ type: "seat-state", roomId, seats: next });
        return next;
      });
      return;
    }
    if (msg.type === "answer") {
      if (msg.to !== peerId) return;
      if (role === "host") {
        host.handleAnswer(msg.from, msg.sdp).catch(() => setUiError("Failed to apply answer"));
      } else {
        guest.handleAnswer(msg.sdp).catch(() => setUiError("Failed to apply answer"));
      }
      return;
    }
    if (msg.type === "ice") {
      if (msg.to !== peerId) return;
      if (role === "host") {
        host.handleIce(msg.from, msg.candidate).catch(() => setUiError("Failed to apply ice"));
      } else {
        guest.handleIce(msg.candidate).catch(() => setUiError("Failed to apply ice"));
      }
      return;
    }
    if (msg.type === "offer") {
      if (msg.to !== peerId) return;
      if (role === "host") {
        host.handleOffer(msg.from, msg.sdp).catch(() => setUiError("Failed to handle offer"));
      } else {
        guest.handleOffer(msg.sdp).catch(() => setUiError("Failed to handle offer"));
      }
      return;
    }

    if (msg.type === "peer-left") {
      if (role === "host") host.dropPeer(msg.peerId);
      return;
    }

    if (msg.type === "leave") {
      if (localMode) {
        setLocalPeerRoles((prev) => {
          const next = { ...prev };
          delete next[msg.peerId];
          return next;
        });
      }
      return;
    }
  }

  useEffect(() => {
    if (role !== "host") return;
    if (signaling.status !== "open") return;
    if (!roomId) return;
    signaling.send({ type: "host", roomId, hostPeerId: peerId });
    if (localMode) signaling.send({ type: "seat-state", roomId, seats: localSeats });
  }, [peerId, role, roomId, signaling.status]);

  useEffect(() => {
    const derived = members.find((m) => m.role === "host")?.peer_id ?? null;
    if (derived && derived !== hostPeerId) setHostPeerId(derived);
  }, [hostPeerId, members]);

  useEffect(() => {
    if (!localMode) return;
    if (!roomId) return;
    setRoom({
      id: roomId,
      name: `Local ${roomId}`,
      game_name: "Local Quick Test",
      host_user_id: "local",
      status: "waiting",
      created_at: new Date().toISOString(),
    });
  }, [localMode, roomId]);

  useEffect(() => {
    if (!localMode) return;
    if (asParam === "host" || asParam === "player" || asParam === "viewer") setRole(asParam);
  }, [asParam, localMode]);

  useEffect(() => {
    if (!localMode) return;
    if (role === "host") setSeat(1);
  }, [localMode, role]);

  useEffect(() => {
    if (!localMode) return;
    setLocalPeerRoles((prev) => ({ ...prev, [peerId]: role }));
  }, [localMode, peerId, role]);

  useEffect(() => {
    if (!localMode) return;
    if (role !== "host") return;
    setLocalSeats({ 1: peerId, 2: null, 3: null, 4: null });
  }, [localMode, peerId, role]);

  useEffect(() => {
    if (!auth.ready || !auth.userId || !roomId) return;
    if (localMode) return;
    let cancelled = false;

    async function load() {
      setUiError(null);
      const { data, error } = await supabase
        .from("rooms")
        .select("id,name,game_name,host_user_id,status,created_at")
        .eq("id", roomId)
        .single();
      if (error) {
        if (!cancelled) setUiError(error.message);
        return;
      }
      if (!cancelled) setRoom(data as RoomRow);

      const isHost = (data as RoomRow).host_user_id === auth.userId;
      if (!cancelled) {
        setRole(isHost ? "host" : "player");
        if (isHost) setSeat(1);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [auth.ready, auth.userId, roomId]);

  useEffect(() => {
    if (!auth.ready || !auth.userId || !roomId) return;
    if (!room) return;
    if (localMode) return;
    let cancelled = false;

    async function ensureMember() {
      const effectiveRole: Role = room.host_user_id === auth.userId ? "host" : role;
      const effectiveSeat: Seat | null = effectiveRole === "host" ? 1 : null;

      const { data, error } = await supabase
        .from("room_members")
        .upsert(
          {
            room_id: roomId,
            user_id: auth.userId,
            role: effectiveRole,
            seat: effectiveSeat,
            peer_id: peerId,
          },
          { onConflict: "room_id,user_id" }
        )
        .select("id,room_id,user_id,role,seat,peer_id,joined_at")
        .single();

      if (error) {
        if (!cancelled) setUiError(error.message);
        return;
      }

      const nextSeat = ((data as MemberRow).seat ?? null) as Seat | null;
      if (!cancelled) setSeat(nextSeat);
    }

    ensureMember();
    return () => {
      cancelled = true;
    };
  }, [auth.ready, auth.userId, peerId, role, room, roomId]);

  useEffect(() => {
    if (!roomId) return;
    if (localMode) return;
    let cancelled = false;

    async function poll() {
      const { data, error } = await supabase
        .from("room_members")
        .select("id,room_id,user_id,role,seat,peer_id,joined_at")
        .eq("room_id", roomId)
        .order("joined_at", { ascending: true });
      if (cancelled) return;
      if (error) {
        setUiError(error.message);
        return;
      }
      setMembers((data as MemberRow[]) ?? []);
    }

    poll();
    const t = setInterval(poll, 1500);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [roomId]);

  useEffect(() => {
    if (!seat) return;
    if (role === "host") return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const mapped = mapKeyboardEventToInputKey(e);
      if (!mapped) return;
      const ok = guest.sendInput(makeInputEvent({ seat, kind: "down", key: mapped }));
      if (!ok) setUiError("输入通道未就绪（DataChannel not open）");
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const mapped = mapKeyboardEventToInputKey(e);
      if (!mapped) return;
      const ok = guest.sendInput(makeInputEvent({ seat, kind: "up", key: mapped }));
      if (!ok) setUiError("输入通道未就绪（DataChannel not open）");
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [guest, role, seat]);

  const tapInput = (key: InputEvent["key"]) => {
    if (!seat) return;
    const downOk = guest.sendInput(makeInputEvent({ seat, kind: "down", key }));
    setTimeout(() => {
      guest.sendInput(makeInputEvent({ seat, kind: "up", key }));
    }, 150);
    if (!downOk) setUiError("输入通道未就绪（DataChannel not open）");
  };

  const claimSeat = async (next: Seat) => {
    if (next === 1 && role !== "host") {
      setUiError("P1 为房主固定座位");
      return;
    }
    if (role === "host") {
      setUiError(null);
      setSeat(1);
      return;
    }
    if (localMode) {
      setUiError(null);
      if (next === 1) {
        setUiError("P1 为房主固定座位");
        return;
      }
      signaling.send({ type: "seat-claim", roomId, peerId, seat: next });
      return;
    }
    if (!auth.userId) return;
    const taken = members.some((m) => m.seat === next && m.user_id !== auth.userId);
    if (taken) {
      setUiError("座位已被占用");
      return;
    }
    const { error } = await supabase
      .from("room_members")
      .update({ seat: next, role: role === "viewer" ? "player" : role })
      .eq("room_id", roomId)
      .eq("user_id", auth.userId);
    if (error) {
      setUiError(error.message);
      return;
    }
    setSeat(next);
  };

  const leaveSeat = async () => {
    if (role === "host") {
      setUiError(null);
      setSeat(1);
      return;
    }
    if (localMode) {
      setUiError(null);
      signaling.send({ type: "seat-release", roomId, peerId });
      return;
    }
    if (!auth.userId) return;
    const { error } = await supabase
      .from("room_members")
      .update({ seat: null })
      .eq("room_id", roomId)
      .eq("user_id", auth.userId);
    if (error) {
      setUiError(error.message);
      return;
    }
    setSeat(null);
  };

  const isHost = localMode ? role === "host" : room && auth.userId ? room.host_user_id === auth.userId : false;

  const displayMembers: MemberRow[] = useMemo(() => {
    if (!localMode) return members;
    return Object.entries(localPeerRoles).map(([p, r]) => ({
      id: p,
      room_id: roomId,
      user_id: p,
      role: r,
      seat: (Object.entries(localSeats).find(([, v]) => v === p)?.[0] ? Number(Object.entries(localSeats).find(([, v]) => v === p)![0]) : null) as number | null,
      peer_id: p,
      joined_at: new Date().toISOString(),
    }));
  }, [localMode, localPeerRoles, localSeats, members, roomId]);

  const videoElRef = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const el = videoElRef.current;
    if (!el) return;
    if (!guest.remoteStream) return;
    el.muted = true;
    el.autoplay = true;
    el.srcObject = guest.remoteStream;
    const onLoaded = () => {
      el.play().catch(() => {
      });
    };
    el.addEventListener("loadedmetadata", onLoaded);
    onLoaded();
    return () => {
      el.removeEventListener("loadedmetadata", onLoaded);
    };
  }, [guest.remoteStream]);

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="mx-auto max-w-6xl p-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <Link to="/" className="text-xs text-zinc-400 hover:text-zinc-200">
              ← 返回大厅
            </Link>
            <div className="mt-2 text-lg font-semibold">{room ? room.name : "加载中..."}</div>
            <div className="mt-1 text-xs text-zinc-400">
              {room ? room.game_name : ""} · signaling: {signaling.status}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-300">
              peer {peerId.slice(0, 8)}
            </div>
          </div>
        </div>

        {auth.error && !localMode ? <div className="mt-4 rounded-lg border border-red-900 bg-red-950/40 p-3 text-sm">{auth.error}</div> : null}
        {uiError ? <div className="mt-4 rounded-lg border border-red-900 bg-red-950/40 p-3 text-sm">{uiError}</div> : null}

        <div className="mt-6 grid gap-4 lg:grid-cols-[1fr_360px]">
          <div className="grid gap-4">
            {isHost ? (
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium">房主控制</div>
                    <div className="mt-1 text-xs text-zinc-400">
                      本地 ROM 仅在你的浏览器中使用，不会上传。{localMode ? "（本地快速模式：不写入 Supabase）" : ""}
                    </div>
                  </div>
                  <div className="text-xs text-zinc-400">连接数：{host.peerCount}</div>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm hover:bg-zinc-900">
                    <input
                      type="file"
                      accept=".zip,.7z,.bin,.rom,.dat,.iso,.cue"
                      className="hidden"
                      onChange={(e) => setRomFile(e.target.files?.[0] ?? null)}
                    />
                    选择 ROM
                  </label>
                  <div className="text-sm text-zinc-300">{romFile ? romFile.name : "未选择"}</div>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
                <div className="text-sm font-medium">观看模式</div>
                <div className="mt-1 text-xs text-zinc-400">画面来自房主视频流；占座后可回传按键。</div>
              </div>
            )}

            <div className="grid gap-3">
              {isHost ? (
                <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-3">
                  <div className="text-xs text-zinc-400">房主画面（Arcade / FBNeo，将被推流）</div>
                  <div className="mt-2">
                    <div className="relative overflow-hidden rounded-lg border border-zinc-800 bg-black">
                      <div className="aspect-[4/3] w-full">
                        {romFile ? <Cps1Emulator romFile={romFile} onCanvasReady={setCaptureCanvas} /> : null}
                      </div>
                      <div className="pointer-events-none absolute left-0 top-0 p-2 text-[11px] leading-4 text-zinc-200">
                        {overlayLines.map((l) => (
                          <div key={l}>{l}</div>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="mt-2 text-[11px] text-zinc-500">提示：圆桌骑士通常需要 MAME/FBNeo 对应的 ROM set（常见文件名：knights.zip）。</div>
                </div>
              ) : (
                <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-3">
                  <div className="text-xs text-zinc-400">房主视频流</div>
                  <div className="mt-2 overflow-hidden rounded-lg border border-zinc-800 bg-black">
                    <video ref={videoElRef} className="aspect-[4/3] w-full" playsInline muted autoPlay />
                  </div>
                  <div className="mt-2 text-xs text-zinc-500">WebRTC: {guest.state} · input: {guest.inputChannelState}</div>
                </div>
              )}
            </div>
          </div>

          <div className="grid gap-4">
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
              <div className="flex items-center justify-between">
                <div className="text-sm font-medium">座位</div>
                <div className="text-xs text-zinc-400">你的座位：{seat ? seatLabel(seat) : "无"}</div>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                {([1, 2, 3, 4] as const).map((s) => {
                  const holder = localMode ? displayMembers.find((m) => m.seat === s) : members.find((m) => m.seat === s);
                  const taken = localMode ? Boolean(holder) || s === 1 : Boolean(holder);
                  const mine = localMode ? seat === s : holder?.user_id === auth.userId;
                  const lockedByHost = s === 1;
                  return (
                    <button
                      key={s}
                      className={`rounded-lg border px-3 py-2 text-left text-sm transition ${
                        mine
                          ? "border-emerald-700 bg-emerald-950/30"
                          : taken
                            ? "border-zinc-800 bg-zinc-950 text-zinc-500"
                            : "border-zinc-700 bg-zinc-950 hover:bg-zinc-900"
                      }`}
                      onClick={() => claimSeat(s)}
                      disabled={(lockedByHost && !isHost) || (taken && !mine)}
                    >
                      <div className="font-medium">{seatLabel(s)}</div>
                      <div className="mt-1 text-[11px] text-zinc-400">
                        {lockedByHost ? "host" : holder ? holder.role : mine ? "你" : "空"}
                      </div>
                    </button>
                  );
                })}
              </div>
              <div className="mt-3 flex items-center justify-between gap-3">
                <div className="text-xs text-zinc-500">键位：方向键/WASD，Z/X/C/V，Shift=coin，Enter=start</div>
                <button
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-200 hover:bg-zinc-900 disabled:opacity-50"
                  onClick={leaveSeat}
                  disabled={!seat}
                >
                  让位
                </button>
              </div>

              {!isHost && seat ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 hover:bg-zinc-900"
                    onClick={() => tapInput("coin")}
                  >
                    投币
                  </button>
                  <button
                    className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 hover:bg-zinc-900"
                    onClick={() => tapInput("start")}
                  >
                    开始/加入
                  </button>
                </div>
              ) : null}
            </div>

            <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
              <div className="flex items-center justify-between">
                <div className="text-sm font-medium">房间成员</div>
                <div className="text-xs text-zinc-400">{displayMembers.length}</div>
              </div>
              <div className="mt-3 max-h-[260px] overflow-auto rounded-lg border border-zinc-800">
                {displayMembers.length === 0 ? (
                  <div className="p-3 text-sm text-zinc-400">暂无成员</div>
                ) : (
                  <div className="divide-y divide-zinc-800">
                    {displayMembers.map((m) => (
                      <div key={m.id} className="p-3">
                        <div className="flex items-center justify-between">
                          <div className="text-sm text-zinc-100">{m.user_id.slice(0, 8)}</div>
                          <div className="text-xs text-zinc-400">{m.role}</div>
                        </div>
                        <div className="mt-1 text-xs text-zinc-500">seat: {m.seat ?? "-"} · peer: {m.peer_id.slice(0, 8)}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
