import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { supabase } from "@/lib/supabase";
import { useAnonAuth } from "@/hooks/useAnonAuth";

type RoomRow = {
  id: string;
  name: string;
  game_name: string;
  host_user_id: string;
  status: "waiting" | "playing" | "ended";
  created_at: string;
};

function formatTime(iso: string) {
  const d = new Date(iso);
  return d.toLocaleString();
}

export default function Lobby() {
  const nav = useNavigate();
  const auth = useAnonAuth();
  const [rooms, setRooms] = useState<RoomRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const [localJoinId, setLocalJoinId] = useState("");

  const [roomName, setRoomName] = useState("");
  const [gameName, setGameName] = useState("Knights of the Round");

  const userIdShort = useMemo(() => (auth.userId ? auth.userId.slice(0, 8) : ""), [auth.userId]);

  const canUseSupabaseLobby = auth.ready && Boolean(auth.userId) && !auth.error;

  const createLocalRoom = () => {
    const id = `local-${(globalThis.crypto?.randomUUID?.() ?? String(Date.now())).toString().replace(/[^a-zA-Z0-9-]/g, "").slice(0, 12)}`;
    nav(`/room/${id}?local=1&as=host`);
  };

  const joinLocalRoom = () => {
    const id = localJoinId.trim();
    if (!id) return;
    nav(`/room/${id}?local=1&as=player`);
  };

  const loadRooms = async () => {
    setLoading(true);
    setErr(null);
    const { data, error } = await supabase
      .from("rooms")
      .select("id,name,game_name,host_user_id,status,created_at")
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) {
      setErr(error.message);
      setLoading(false);
      return;
    }
    setRooms((data as RoomRow[]) ?? []);
    setLoading(false);
  };

  useEffect(() => {
    if (canUseSupabaseLobby) loadRooms();
  }, []);

  const createRoom = async () => {
    if (!auth.userId) return;
    setLoading(true);
    setErr(null);
    const name = roomName.trim() || "未命名房间";
    const game = gameName.trim() || "Unknown";
    const { data, error } = await supabase
      .from("rooms")
      .insert({ name, game_name: game, host_user_id: auth.userId, status: "waiting" })
      .select("id")
      .single();
    if (error) {
      setErr(error.message);
      setLoading(false);
      return;
    }
    const id = (data as { id: string }).id;
    nav(`/room/${id}`);
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="mx-auto max-w-5xl p-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-lg font-semibold">街机联机大厅</div>
            <div className="mt-1 text-xs text-zinc-400">
              {canUseSupabaseLobby ? `你已以匿名身份登录：${userIdShort}` : "当前未连接 Supabase 登录，建议使用本地快速测试模式"}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm hover:bg-zinc-800"
              onClick={loadRooms}
              disabled={!canUseSupabaseLobby || loading}
            >
              刷新
            </button>
          </div>
        </div>

        {auth.error ? <div className="mt-4 rounded-lg border border-red-900 bg-red-950/40 p-3 text-sm">{auth.error}</div> : null}
        {err ? <div className="mt-4 rounded-lg border border-red-900 bg-red-950/40 p-3 text-sm">{err}</div> : null}

        <div className="mt-6 grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
            <div className="text-sm font-medium">本地快速测试（不依赖 Supabase Auth）</div>
            <div className="mt-1 text-xs text-zinc-400">用于立刻验证：WebRTC 视频推流 + DataChannel 输入回传。</div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-500"
                onClick={createLocalRoom}
              >
                创建本地房间（房主）
              </button>
              <input
                className="min-w-[180px] flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-zinc-600"
                value={localJoinId}
                onChange={(e) => setLocalJoinId(e.target.value)}
                placeholder="输入房间ID，例如 local-xxxx"
              />
              <button
                className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 hover:bg-zinc-900 disabled:opacity-50"
                onClick={joinLocalRoom}
                disabled={!localJoinId.trim()}
              >
                加入本地房间
              </button>
            </div>
            <div className="mt-2 text-xs text-zinc-500">需要同时运行信令：请用 `npm run dev:all` 启动。</div>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
            <div className="text-sm font-medium">创建房间（你将成为房主）</div>
            <div className="mt-3 grid gap-2">
              <label className="grid gap-1 text-xs text-zinc-400">
                房间名
                <input
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-zinc-600"
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  placeholder="例如：今晚来一把"
                />
              </label>
              <label className="grid gap-1 text-xs text-zinc-400">
                游戏名
                <input
                  className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-zinc-600"
                  value={gameName}
                  onChange={(e) => setGameName(e.target.value)}
                  placeholder="例如：Knights of the Round"
                />
              </label>
              <button
                className="mt-2 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
                onClick={createRoom}
                disabled={!canUseSupabaseLobby || loading}
              >
                创建并进入
              </button>
              <div className="text-xs text-zinc-500">ROM 仅在房主本地选择，不会上传。</div>
            </div>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
            <div className="text-sm font-medium">可加入房间</div>
            <div className="mt-3 max-h-[360px] overflow-auto rounded-lg border border-zinc-800">
              {loading && rooms.length === 0 ? (
                <div className="p-4 text-sm text-zinc-400">加载中...</div>
              ) : rooms.length === 0 ? (
                <div className="p-4 text-sm text-zinc-400">暂无房间</div>
              ) : (
                <div className="divide-y divide-zinc-800">
                  {rooms.map((r) => (
                    <Link
                      key={r.id}
                      to={`/room/${r.id}`}
                      className="block p-3 hover:bg-zinc-900"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <div className="text-sm font-medium text-zinc-100">{r.name}</div>
                          <div className="mt-1 text-xs text-zinc-400">{r.game_name}</div>
                        </div>
                        <div className="text-right">
                          <div className="text-xs text-zinc-400">{r.status}</div>
                          <div className="mt-1 text-[11px] text-zinc-500">{formatTime(r.created_at)}</div>
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
