import http from "node:http";
import { WebSocketServer } from "ws";

type RoomId = string;
type PeerId = string;
type Role = "host" | "player" | "viewer";

type ClientToServer =
  | { type: "join"; roomId: RoomId; peerId: PeerId; role: Role }
  | { type: "leave"; roomId: RoomId; peerId: PeerId }
  | { type: "offer"; roomId: RoomId; from: PeerId; to: PeerId; sdp: RTCSessionDescriptionInit }
  | { type: "answer"; roomId: RoomId; from: PeerId; to: PeerId; sdp: RTCSessionDescriptionInit }
  | { type: "ice"; roomId: RoomId; from: PeerId; to: PeerId; candidate: RTCIceCandidateInit };

type ServerToClient =
  | { type: "host"; roomId: RoomId; hostPeerId: PeerId | null }
  | { type: "peer-joined"; roomId: RoomId; peerId: PeerId; role: Role }
  | { type: "peer-left"; roomId: RoomId; peerId: PeerId }
  | { type: "offer"; roomId: RoomId; from: PeerId; to: PeerId; sdp: RTCSessionDescriptionInit }
  | { type: "answer"; roomId: RoomId; from: PeerId; to: PeerId; sdp: RTCSessionDescriptionInit }
  | { type: "ice"; roomId: RoomId; from: PeerId; to: PeerId; candidate: RTCIceCandidateInit }
  | { type: "error"; message: string };

type WsMeta = {
  roomId: RoomId | null;
  peerId: PeerId | null;
  role: Role | null;
};

type RoomState = {
  hostPeerId: PeerId | null;
  peers: Map<PeerId, { ws: import("ws").WebSocket; role: Role }>;
};

const port = Number(process.env.PORT ?? 5174);

const server = http.createServer();
const wss = new WebSocketServer({ server });

const rooms = new Map<RoomId, RoomState>();

function getOrCreateRoom(roomId: RoomId): RoomState {
  const existing = rooms.get(roomId);
  if (existing) return existing;
  const next: RoomState = { hostPeerId: null, peers: new Map() };
  rooms.set(roomId, next);
  return next;
}

function send(ws: import("ws").WebSocket, msg: ServerToClient) {
  if (ws.readyState !== ws.OPEN) return;
  ws.send(JSON.stringify(msg));
}

function broadcast(room: RoomState, msg: ServerToClient, exceptPeerId?: PeerId) {
  for (const [peerId, p] of room.peers.entries()) {
    if (exceptPeerId && peerId === exceptPeerId) continue;
    send(p.ws, msg);
  }
}

function cleanupRoomIfEmpty(roomId: RoomId) {
  const room = rooms.get(roomId);
  if (!room) return;
  if (room.peers.size === 0) rooms.delete(roomId);
}

wss.on("connection", (ws) => {
  const meta: WsMeta = { roomId: null, peerId: null, role: null };

  ws.on("message", (data) => {
    let msg: ClientToServer;
    try {
      msg = JSON.parse(data.toString()) as ClientToServer;
    } catch {
      send(ws, { type: "error", message: "Invalid JSON" });
      return;
    }

    if (msg.type === "join") {
      meta.roomId = msg.roomId;
      meta.peerId = msg.peerId;
      meta.role = msg.role;

      const room = getOrCreateRoom(msg.roomId);
      room.peers.set(msg.peerId, { ws, role: msg.role });

      if (msg.role === "host") {
        room.hostPeerId = msg.peerId;
        broadcast(room, { type: "host", roomId: msg.roomId, hostPeerId: msg.peerId }, msg.peerId);
      } else {
        send(ws, { type: "host", roomId: msg.roomId, hostPeerId: room.hostPeerId });
        if (room.hostPeerId) {
          const host = room.peers.get(room.hostPeerId);
          if (host) {
            send(host.ws, { type: "peer-joined", roomId: msg.roomId, peerId: msg.peerId, role: msg.role });
          }
        }
      }

      broadcast(room, { type: "peer-joined", roomId: msg.roomId, peerId: msg.peerId, role: msg.role }, msg.peerId);
      return;
    }

    if (!meta.roomId) {
      send(ws, { type: "error", message: "Must join first" });
      return;
    }

    const room = rooms.get(meta.roomId);
    if (!room) {
      send(ws, { type: "error", message: "Room not found" });
      return;
    }

    if (msg.type === "leave") {
      const leavingPeerId = msg.peerId;
      room.peers.delete(leavingPeerId);
      if (room.hostPeerId === leavingPeerId) room.hostPeerId = null;
      broadcast(room, { type: "peer-left", roomId: msg.roomId, peerId: leavingPeerId });
      cleanupRoomIfEmpty(msg.roomId);
      return;
    }

    if (msg.type === "offer" || msg.type === "answer" || msg.type === "ice") {
      const to = room.peers.get(msg.to);
      if (!to) {
        send(ws, { type: "error", message: "Target peer not found" });
        return;
      }
      send(to.ws, msg);
      return;
    }
  });

  ws.on("close", () => {
    const roomId = meta.roomId;
    const peerId = meta.peerId;
    if (!roomId || !peerId) return;
    const room = rooms.get(roomId);
    if (!room) return;
    room.peers.delete(peerId);
    if (room.hostPeerId === peerId) room.hostPeerId = null;
    broadcast(room, { type: "peer-left", roomId, peerId });
    cleanupRoomIfEmpty(roomId);
  });
});

server.listen(port);
