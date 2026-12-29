-- v21 De open vraag: archief van de brieven in de boom (docs/fo-brieven.md).
-- RLS aan, iedereen mag lezen, alleen de server (service-rol) schrijft.
create table if not exists public.brieven (
  id           text primary key,
  schrijver    text not null,
  vraag_soort  text not null,                 -- ding | vriend | licht | zon
  status       text not null,                 -- dicht | open | beantwoord | gesloten | doorgegeven | altijd
  geschreven   timestamptz not null default now(),
  inhoud       jsonb not null                 -- de hele brief: feiten, vraag, dragers, antwoord
);
alter table public.brieven enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='brieven' and policyname='brieven_lezen') then
    create policy brieven_lezen on public.brieven for select to anon, authenticated using (true);
  end if;
end $$;
create index if not exists brieven_geschreven_idx on public.brieven (geschreven desc);
