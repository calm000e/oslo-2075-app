-- Oslo 2075: spilleder-delen.
-- Kjør schema.sql først. Lim så inn hele denne fila i Supabase → SQL Editor → Run.
-- Den kan kjøres flere ganger uten å ødelegge noe.

-- ---------- versjonsnummer og vern på karakterene ----------
-- rev øker med 1 for hver endring. Appen lagrer bare hvis rev er den samme som da den hentet
-- karakteren, så et åpent ark ikke overskriver det spillederen nettopp har gjort.
alter table public.characters add column if not exists rev bigint not null default 0;

create or replace function public.characters_before_update() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.owner_id is distinct from old.owner_id then
    raise exception 'Eieren av en karakter kan ikke endres.';
  end if;
  -- Bare eieren kan knytte karakteren til en kampanje. Andre kan bare løsne den (det skjer også når en kampanje slettes).
  if new.campaign_id is distinct from old.campaign_id and new.campaign_id is not null
     and auth.uid() is not null and auth.uid() <> old.owner_id then
    raise exception 'Bare eieren kan knytte karakteren til en kampanje.';
  end if;
  new.rev = old.rev + 1;
  new.updated_at = now();
  return new;
end $$;
drop trigger if exists characters_touch on public.characters;
drop trigger if exists characters_before_update on public.characters;
create trigger characters_before_update before update on public.characters
  for each row execute function public.characters_before_update();

-- ---------- ett notat per karakter, og ett for hele kampanjen (character_id er tom) ----------
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gm_notes_ett_per_karakter') then
    delete from public.gm_notes a using public.gm_notes b
      where a.campaign_id = b.campaign_id and a.character_id is not distinct from b.character_id
        and (a.updated_at, a.id) < (b.updated_at, b.id);
    alter table public.gm_notes add constraint gm_notes_ett_per_karakter
      unique nulls not distinct (campaign_id, character_id);
  end if;
end $$;

-- ---------- spilleder-handlinger ----------
-- Endrer avviket for én eller flere karakterer i kampanjen, og fører det i Jante-loggen.
create or replace function public.gm_adjust_jante(cid uuid, char_ids uuid[], delta int, note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r record; j jsonb; before int; after int; now_ms bigint;
  result jsonb := '[]'::jsonb;
begin
  if not public.is_gm(cid) then raise exception 'Bare spillederen kan gjøre dette.'; end if;
  if delta is null or delta < -10 or delta > 10 or delta = 0 then raise exception 'Endringen må være mellom −10 og 10.'; end if;
  if coalesce(btrim(note), '') = '' then raise exception 'Skriv en grunn.'; end if;
  now_ms := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  for r in select id, data from characters where campaign_id = cid and id = any(char_ids) order by id for update loop
    j := coalesce(r.data -> 'jante', '{}'::jsonb);
    before := coalesce((j ->> 'score')::int, 0);
    after := greatest(0, least(10, before + delta));
    j := j || jsonb_build_object(
      'score', after,
      'sessionStart', coalesce((j ->> 'sessionStart')::int, before),
      'sessionMax', greatest(coalesce((j ->> 'sessionMax')::int, before), after),
      'log', coalesce(j -> 'log', '[]'::jsonb) || jsonb_build_array(
        jsonb_build_object('t', now_ms, 'delta', after - before, 'note', btrim(note), 'gm', true)));
    update characters set data = jsonb_set(r.data, '{jante}', j) where id = r.id;
    result := result || jsonb_build_array(jsonb_build_object('id', r.id, 'name', r.data ->> 'name', 'score', after, 'delta', after - before));
  end loop;
  return result;
end $$;

-- Avslutter økta for alle i kampanjen. Steg scoren i løpet av økta, kommer et brev fra
-- Skatteetaten på 10 kr × den høyeste scoren i økta, akkurat som på arket.
-- 006_sessions.sql lager en nyere utgave (med øktlogg og ubetalte bøter). Denne lages derfor bare hvis
-- funksjonen ikke finnes fra før, så det å kjøre denne fila på nytt ikke tar den nyere utgaven tilbake.
do $guard$ begin
  if to_regprocedure('public.gm_end_session(uuid)') is null then
    execute $fn$
    create or replace function public.gm_end_session(cid uuid)
    returns jsonb language plpgsql security definer set search_path = public as $$
    declare
      r record; j jsonb; score int; s_start int; s_max int; amount int; now_ms bigint; entry jsonb;
      result jsonb := '[]'::jsonb;
    begin
      if not public.is_gm(cid) then raise exception 'Bare spillederen kan gjøre dette.'; end if;
      now_ms := (extract(epoch from clock_timestamp()) * 1000)::bigint;
      for r in select id, data from characters where campaign_id = cid order by id for update loop
        j := coalesce(r.data -> 'jante', '{}'::jsonb);
        score := coalesce((j ->> 'score')::int, 0);
        s_start := coalesce((j ->> 'sessionStart')::int, score);
        s_max := coalesce((j ->> 'sessionMax')::int, score);
        if s_max > s_start then
          amount := 10 * s_max;
          j := jsonb_set(j, '{letters}', coalesce(j -> 'letters', '[]'::jsonb) || jsonb_build_array(
            jsonb_build_object('id', gen_random_uuid()::text, 'amount', amount, 'paid', false, 't', now_ms)));
          entry := jsonb_build_object('t', now_ms, 'delta', 0, 'note', format('Økta er over. Brev fra Skatteetaten: %s kr', amount), 'gm', true);
        else
          amount := null;
          entry := jsonb_build_object('t', now_ms, 'delta', 0, 'note', 'Økta er over. Ingen brev.', 'gm', true);
        end if;
        j := j || jsonb_build_object('sessionStart', score, 'sessionMax', score,
          'log', coalesce(j -> 'log', '[]'::jsonb) || jsonb_build_array(entry));
        update characters set data = jsonb_set(r.data, '{jante}', j) where id = r.id;
        result := result || jsonb_build_array(jsonb_build_object('id', r.id, 'name', r.data ->> 'name', 'amount', amount));
      end loop;
      return result;
    end $$;
    $fn$;
  end if;
end $guard$;

revoke execute on function public.gm_adjust_jante(uuid, uuid[], int, text) from public, anon;
revoke execute on function public.gm_end_session(uuid) from public, anon;
grant execute on function public.gm_adjust_jante(uuid, uuid[], int, text) to authenticated;
grant execute on function public.gm_end_session(uuid) to authenticated;

-- ---------- sanntid: åpne ark og mannskapslista oppdaterer seg selv ----------
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'characters') then
    alter publication supabase_realtime add table public.characters;
  end if;
end $$;
