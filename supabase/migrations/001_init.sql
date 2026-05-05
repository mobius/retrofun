create extension if not exists pgcrypto;

create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  name varchar(80) not null,
  game_name varchar(100) not null,
  host_user_id uuid not null,
  status varchar(20) not null default 'waiting' check (status in ('waiting', 'playing', 'ended')),
  created_at timestamptz not null default now()
);

create index if not exists idx_rooms_status on public.rooms(status);
create index if not exists idx_rooms_created_at on public.rooms(created_at desc);

create table if not exists public.room_members (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null,
  user_id uuid not null,
  role varchar(10) not null check (role in ('host', 'player', 'viewer')),
  seat integer check (seat between 1 and 4),
  peer_id varchar(120) not null,
  joined_at timestamptz not null default now()
);

create index if not exists idx_room_members_room_id on public.room_members(room_id);
create unique index if not exists uq_room_members_room_user on public.room_members(room_id, user_id);
create unique index if not exists uq_room_members_room_peer on public.room_members(room_id, peer_id);

create table if not exists public.game_sessions (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz
);

create index if not exists idx_game_sessions_room_id on public.game_sessions(room_id);

alter table public.rooms enable row level security;
alter table public.room_members enable row level security;
alter table public.game_sessions enable row level security;

drop policy if exists rooms_select_all on public.rooms;
create policy rooms_select_all on public.rooms for select using (true);

drop policy if exists rooms_insert_host on public.rooms;
create policy rooms_insert_host on public.rooms for insert with check (auth.uid() = host_user_id);

drop policy if exists rooms_update_host on public.rooms;
create policy rooms_update_host on public.rooms for update using (auth.uid() = host_user_id) with check (auth.uid() = host_user_id);

drop policy if exists rooms_delete_host on public.rooms;
create policy rooms_delete_host on public.rooms for delete using (auth.uid() = host_user_id);

drop policy if exists room_members_select_all on public.room_members;
create policy room_members_select_all on public.room_members for select using (true);

drop policy if exists room_members_insert_self on public.room_members;
create policy room_members_insert_self on public.room_members for insert with check (auth.uid() = user_id);

drop policy if exists room_members_update_self_or_host on public.room_members;
create policy room_members_update_self_or_host on public.room_members
for update
using (
  auth.uid() = user_id
  or exists (select 1 from public.rooms r where r.id = room_id and r.host_user_id = auth.uid())
)
with check (
  auth.uid() = user_id
  or exists (select 1 from public.rooms r where r.id = room_id and r.host_user_id = auth.uid())
);

drop policy if exists room_members_delete_self_or_host on public.room_members;
create policy room_members_delete_self_or_host on public.room_members
for delete
using (
  auth.uid() = user_id
  or exists (select 1 from public.rooms r where r.id = room_id and r.host_user_id = auth.uid())
);

drop policy if exists game_sessions_select_all on public.game_sessions;
create policy game_sessions_select_all on public.game_sessions for select using (true);

drop policy if exists game_sessions_insert_host on public.game_sessions;
create policy game_sessions_insert_host on public.game_sessions for insert
with check (exists (select 1 from public.rooms r where r.id = room_id and r.host_user_id = auth.uid()));

drop policy if exists game_sessions_update_host on public.game_sessions;
create policy game_sessions_update_host on public.game_sessions for update
using (exists (select 1 from public.rooms r where r.id = room_id and r.host_user_id = auth.uid()))
with check (exists (select 1 from public.rooms r where r.id = room_id and r.host_user_id = auth.uid()));

grant select on public.rooms to anon;
grant select on public.room_members to anon;
grant select on public.game_sessions to anon;

grant all privileges on public.rooms to authenticated;
grant all privileges on public.room_members to authenticated;
grant all privileges on public.game_sessions to authenticated;
