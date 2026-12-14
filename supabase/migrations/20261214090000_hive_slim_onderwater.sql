-- v18: hive_slim laat ook het onderwater-woordenboek per Botty (ow) weg; owLaatst (de laatste
-- uiting, voor de belletjes in de Construct) blijft. Verder identiek aan de vorige versie.
create or replace function public.hive_slim()
returns json language sql stable set search_path to 'public' as $function$
  select json_build_object(
    'bottys', coalesce((
      select json_agg(
        b - 'brein' - 'breinN' - 'lexicon' - 'herinneringen'
          - 'relaties' - 'chem' - 'erfenis' - 'zelfzorgGeleerd' - 'groei' - 'ow'
      )
      from public.hive_state h, jsonb_array_elements(h.bottys) as b
      where h.id = 'main'
    ), '[]'::json),
    'eieren',       (select eieren       from public.hive_state where id = 'main'),
    'acties',       (select acties       from public.hive_state where id = 'main'),
    'first_opened', (select first_opened from public.hive_state where id = 'main'),
    'last_kweek',   (select last_kweek   from public.hive_state where id = 'main'),
    'egress',       (select ia_bucket->'egress' from public.hive_state where id = 'main'),
    'storing',      (select ia_bucket->'storing' from public.hive_state where id = 'main')
  );
$function$;
