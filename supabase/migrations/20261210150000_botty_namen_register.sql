-- Uniek namenregister voor Botty's.
-- Elke naam die ooit gegeven is staat hier precies één keer (hoofdletterongevoelig).
-- hive-tick claimt via claim_botty_naam() atomisch de eerste vrije kandidaat die de
-- ouders bedachten. Iedereen mag het register lezen; alleen de service-rol schrijft.

create table if not exists public.botty_namen (
  naam_lc    text primary key,
  naam       text not null,
  bid        text,
  ouders     text[],
  bron       text not null default 'tick',
  gegeven_op timestamptz not null default now()
);

alter table public.botty_namen enable row level security;

do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'botty_namen' and policyname = 'botty_namen_lezen') then
    create policy botty_namen_lezen on public.botty_namen for select to anon, authenticated using (true);
  end if;
end $$;

-- Historie: alle namen die al bestonden zijn voortaan bezet (klassiek + stamboom + levens + nu levend).
insert into public.botty_namen (naam_lc, naam, bron)
select lower(n), min(n), 'historisch' from (
  select unnest(array['Pixel','Nova','Spark','Byte','Echo','Flux','Arc','Volt','Glow','Iris','Zap','Core']) as n
  union all select kind_naam from public.geboorten
  union all select naam from public.levens
  union all select b->>'naam' from public.hive_state h, jsonb_array_elements(h.bottys) b where h.id = 'main'
) x where n is not null and n <> ''
group by lower(n)
on conflict (naam_lc) do nothing;

create or replace function public.claim_botty_naam(p_kandidaten text[], p_bid text default null, p_ouders text[] default null)
returns text language plpgsql security definer set search_path = '' as $$
declare k text; n int;
begin
  foreach k in array coalesce(p_kandidaten, '{}'::text[]) loop
    if k is null or k !~ '^[A-Z][a-z]{2,8}$' then continue; end if;
    insert into public.botty_namen (naam_lc, naam, bid, ouders)
    values (lower(k), k, p_bid, p_ouders)
    on conflict (naam_lc) do nothing;
    get diagnostics n = row_count;
    if n = 1 then return k; end if;
  end loop;
  return null;
end;
$$;

revoke all on function public.claim_botty_naam(text[], text, text[]) from public, anon, authenticated;
grant execute on function public.claim_botty_naam(text[], text, text[]) to service_role;
