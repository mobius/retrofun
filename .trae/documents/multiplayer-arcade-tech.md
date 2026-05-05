## 1.Architecture design

```mermaid
graph TD
  H["房主浏览器"] --> F["React 前端应用"]
  G["玩家/观众浏览器"] --> F

  F --> W["WASM 模拟器(仅房主运行)"]
  F --> RTC["WebRTC RTCPeerConnection"]
  RTC --> ST["STUN/TURN 服务"]

  SIG["信令服务(WebSocket)"] <--> RTC

  F --> SB["Supabase SDK"]
  SB --> SUPA["Supabase 服务"]

  subgraph "Frontend Layer"
    F
    W
    RTC
  end

  subgraph "Signaling Layer"
    SIG
  end

  subgraph "Service Layer (Provided by Supabase)"
    SUPA
  end

  SUPA --> DB["PostgreSQL(房间/成员/历史)"]
```

> 唯一真源：**房主侧 WASM + 本地 ROM + 本地模拟器状态**。
> - 其他端不运行模拟器、不加载 ROM，只接收视频流并回传输入。

## 2.Technology Description
- Frontend: React@18 + TypeScript + vite + WebRTC + WebAssembly
- Backend (BaaS): Supabase（Auth + PostgreSQL + Realtime(可选，用于房间列表/聊天/在线状态)）
- Signaling: Node.js(WebSocket/WS)（仅负责 SDP/ICE 交换与房间内转发）

## 3.Route definitions
| Route | Purpose |
|-------|---------|
| / | 游戏大厅：登录入口、房间列表、创建/加入房间 |
| /room/:id | 游戏房间：WebRTC观看/推流、DataChannel输入、座位与聊天 |
| /profile | 个人中心：账号信息、历史房间/对局摘要 |

## 4.API definitions (If it includes backend services)

本项目的“后端服务”仅指 **WebRTC 信令服务**（WebSocket），不承载游戏模拟与帧同步逻辑。

### 4.1 信令职责边界（必须明确）
- 信令服务：
  - 转发 WebRTC 协商所需的 Offer/Answer/ICE Candidate
  - 维护房间内连接映射（roomId → peers）
  - 不解析/存储 ROM，不参与游戏状态计算
- Supabase：
  - Auth：用户登录/匿名身份
  - Database：房间与成员记录、历史摘要
  - Realtime（可选）：房间列表刷新、在线状态、文字聊天
  - 不承载 WebRTC SDP/ICE 交换（除非你选择用 Realtime 代替独立信令；两者二选一）

### 4.2 WebSocket 信令消息类型（TypeScript）
```ts
export type RoomId = string;
export type PeerId = string;

export type SignalMessage =
  | { type: "join"; roomId: RoomId; peerId: PeerId; role: "host" | "player" | "viewer" }
  | { type: "leave"; roomId: RoomId; peerId: PeerId }
  | { type: "offer"; roomId: RoomId; from: PeerId; to: PeerId; sdp: RTCSessionDescriptionInit }
  | { type: "answer"; roomId: RoomId; from: PeerId; to: PeerId; sdp: RTCSessionDescriptionInit }
  | { type: "ice"; roomId: RoomId; from: PeerId; to: PeerId; candidate: RTCIceCandidateInit };
```

### 4.3 DataChannel 输入消息（房主权威模型）
> 不包含“帧号/锁步确认”；只传输按键事件与时间戳，房主即时应用。

```ts
export type Seat = 1 | 2 | 3 | 4;

export type InputEvent = {
  seat: Seat;
  ts: number; // Date.now()
  kind: "down" | "up";
  key: "up" | "down" | "left" | "right" | "a" | "b" | "c" | "d" | "coin" | "start";
};
```

## 5.Server architecture diagram (If it includes backend services)

```mermaid
graph TD
  C["Client(WebRTC + WS)"] --> WS["WS Gateway"]
  WS --> R["Room Registry(内存映射)"]
  R --> FWD["Message Forwarder"]

  subgraph "Signaling Server"
    WS
    R
    FWD
  end
```

## 6.Data model(if applicable)

### 6.1 Data model definition
```mermaid
erDiagram
  ROOM ||--o{ ROOM_MEMBER : has
  ROOM ||--o{ GAME_SESSION : has

  ROOM {
    uuid id PK
    string name
    string game_name
    string host_user_id
    string status
    timestamp created_at
  }

  ROOM_MEMBER {
    uuid id PK
    uuid room_id
    string user_id
    string role
    int seat
    string peer_id
    timestamp joined_at
  }

  GAME_SESSION {
    uuid id PK
    uuid room_id
    timestamp started_at
    timestamp ended_at
  }
```

### 6.2 Data Definition Language
> 说明：ROM 文件与模拟器状态不入库；仅保存房间/成员/历史摘要。

Room Table (rooms)
```sql
CREATE TABLE rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(80) NOT NULL,
  game_name VARCHAR(100) NOT NULL,
  host_user_id UUID NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'playing', 'ended')),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_rooms_status ON rooms(status);
CREATE INDEX idx_rooms_created_at ON rooms(created_at DESC);
```

Room Members (room_members)
```sql
CREATE TABLE room_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL,
  user_id UUID,
  role VARCHAR(10) NOT NULL CHECK (role IN ('host','player','viewer')),
  seat INTEGER CHECK (seat BETWEEN 1 AND 4),
  peer_id VARCHAR(120) NOT NULL,
  joined_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_room_members_room_id ON room_members(room_id);
CREATE INDEX idx_room_members_peer_id ON room_members(peer_id);
```

Game Sessions (game_sessions)
```sql
CREATE TABLE game_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL,
  started_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  ended_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX idx_game_sessions_room_id ON game_sessions(room_id);
```

RLS & Grants（简化版，按 Supabase 常见约定）
```sql
ALTER TABLE rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE room_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE game_sessions ENABLE ROW LEVEL SECURITY;

-- 基础读：允许 anon 读取房间列表（可按需收紧）
GRANT SELECT ON rooms TO anon;

-- 认证用户：完整读写（可按需细化到策略级别）
GRANT ALL PRIVILEGES ON rooms TO authenticated;
GRANT ALL PRIVILEGES ON room_members TO authenticated;
GRANT ALL PRIVILEGES ON game_sessions TO authenticated;
```
