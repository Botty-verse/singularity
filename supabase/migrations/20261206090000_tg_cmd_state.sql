-- tg_cmd_state — offset-staat voor de inbound Telegram-besturing (telegram-command).
-- Houdt per bron (id='main') het getUpdates-offset bij zodat commando's niet dubbel
-- worden uitgevoerd. Alleen de service-role (edge function) raakt deze tabel aan.
create table if not exists public.tg_cmd_state (
  id text primary key,
  upd_offset bigint not null default 0,
  updated_at timestamptz not null default now()
);

-- RLS aan, geen anon-policy: owner/service-role bypasst, anon wordt geweigerd.
alter table public.tg_cmd_state enable row level security;
