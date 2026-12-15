-- Naamherkomst bij elke geboorte bewaren (voor Telegram-kaart, RSS en stamboom).
-- Additief: nieuwe nullable kolom; commit_hive_tick is ongewijzigd behalve dat
-- naam_herkomst mee wordt ingevoegd.

alter table public.geboorten add column if not exists naam_herkomst jsonb;

create or replace function public.commit_hive_tick(
  p_token uuid, p_state jsonb, p_births jsonb, p_deaths jsonb, p_cleanup boolean
) returns boolean language plpgsql security definer set search_path = '' as $$
declare gate public.hive_tick_gate%rowtype;
begin
  select * into gate from public.hive_tick_gate where id = 'main' for update;
  if gate.committed or gate.token is distinct from p_token or p_token is null
     or gate.lease_until is null or gate.lease_until <= clock_timestamp()
  then return false; end if;
  if p_state->>'id' is distinct from 'main' then raise exception 'invalid hive id'; end if;

  insert into public.hive_state(id, bottys, first_opened, acties, last_updated_at, last_kweek, eieren, ia_bucket)
  select id, bottys, first_opened, acties, last_updated_at, last_kweek, eieren, ia_bucket
  from jsonb_populate_record(null::public.hive_state, p_state)
  on conflict(id) do update set bottys = excluded.bottys, first_opened = excluded.first_opened,
    acties = excluded.acties, last_updated_at = excluded.last_updated_at,
    last_kweek = excluded.last_kweek, eieren = excluded.eieren, ia_bucket = excluded.ia_bucket;

  insert into public.geboorten(kind_id, kind_naam, generatie, oudera_id, oudera_naam,
    ouderb_id, ouderb_naam, genome, grootte, van_a, van_b, mutaties, verwantschap, immigrant, naam_herkomst)
  select kind_id, kind_naam, generatie, oudera_id, oudera_naam, ouderb_id, ouderb_naam,
    genome, grootte, van_a, van_b, mutaties, verwantschap, immigrant, naam_herkomst
  from jsonb_populate_recordset(null::public.geboorten, coalesce(p_births, '[]'::jsonb));

  insert into public.levens(bid, naam, generatie, geboren, gestorven, leeftijd_sec, oorzaak,
    piek_iq, vondsten, kinderen, woorden, vrienden, niveau, genome)
  select bid, naam, generatie, geboren, gestorven, leeftijd_sec, oorzaak,
    piek_iq, vondsten, kinderen, woorden, vrienden, niveau, genome
  from jsonb_populate_recordset(null::public.levens, coalesce(p_deaths, '[]'::jsonb));

  if p_cleanup then
    delete from public.bezoeker_pings where ts < now() - interval '2 minutes';
    delete from public.geboorten where ts < now() - interval '180 days';
    delete from public.levens where ts < now() - interval '180 days';
  end if;
  update public.hive_tick_gate set committed = true where id = 'main';
  return true;
end;
$$;

revoke all on function public.commit_hive_tick(uuid, jsonb, jsonb, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.commit_hive_tick(uuid, jsonb, jsonb, jsonb, boolean) to service_role;
