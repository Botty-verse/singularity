-- v17 Hivenet fase 4: de encyclopedie (Wikipedia) en het register van wat bezoekers de hive geven.
-- Beide tabellen: RLS aan, iedereen mag lezen, alleen de server (service-rol) schrijft.

create table if not exists public.wiki_artikelen (
  titel        text primary key,              -- Wikipedia-titel (of de zoekterm bij een misser)
  samenvatting text,                          -- eerste 1–2 zinnen; null = gezocht maar niets bruikbaars
  url          text,
  zoekterm     text,                          -- waarmee gezocht werd: objecttitel uit agents.json of aangeleerd woord
  bron         text not null default 'object', -- object | link | woord
  object_id    text,                          -- bij welk Construct-object het hoort (indien van toepassing)
  opgehaald_op timestamptz not null default now()
);
alter table public.wiki_artikelen enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='wiki_artikelen' and policyname='wiki_artikelen_lezen') then
    create policy wiki_artikelen_lezen on public.wiki_artikelen for select to anon, authenticated using (true);
  end if;
end $$;

create table if not exists public.gevoerd (
  id     bigint generated always as identity primary key,
  ts     timestamptz not null default now(),
  soort  text not null,     -- aai | voer | medicijn | woord | noem | broed | tik | antibiotica | nieuwe_botty
  inhoud text,              -- bv. het geroepen woord
  bot    text               -- naam van de Botty (indien van toepassing)
);
alter table public.gevoerd enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='gevoerd' and policyname='gevoerd_lezen') then
    create policy gevoerd_lezen on public.gevoerd for select to anon, authenticated using (true);
  end if;
end $$;
create index if not exists gevoerd_ts_idx on public.gevoerd (ts desc);
