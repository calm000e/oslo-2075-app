-- Oslo 2075: øktlogg for spillederen, og ubetalte bøter som gir +1 avvik.
-- Kjør schema.sql og 002–005 først. Lim så inn hele denne fila i Supabase → SQL Editor → Run.
-- Den kan kjøres flere ganger uten å ødelegge noe.
--
-- Når spillederen avslutter økta:
--   1. Den som steg i avvik i løpet av økta, får brev fra Skatteetaten på 10 kr × høyeste score (som før).
--   2. Hvert brev som har ligget ubetalt i mer enn sju dager, gir +1 avvik, én gang per brev
--      (brevet merkes med "overdue": true). Det skjer etter punkt 1, så det gir ikke et nytt brev med en gang.
--   3. Hva som skjedde med hver karakter, lagres i sessions, som bare spillederen ser.

create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  ended_at timestamptz not null default now(),
  summary jsonb not null default '[]'::jsonb
);
create index if not exists sessions_campaign_idx on public.sessions (campaign_id, ended_at desc);

alter table public.sessions enable row level security;
drop policy if exists "sessions: bare spilleder ser" on public.sessions;
create policy "sessions: bare spilleder ser" on public.sessions
  for select to authenticated using (public.is_gm(campaign_id));
-- Ingen regler for insert/update/delete: rader lages bare av gm_end_session.

grant select on public.sessions to authenticated;
revoke all on public.sessions from anon;

create or replace function public.gm_end_session(cid uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r record; j jsonb; score int; s_start int; s_max int; amount int; now_ms bigint; entries jsonb;
  letters jsonb; l jsonb; x jsonb; overdue int; week_ms bigint := 7 * 24 * 3600 * 1000;
  result jsonb := '[]'::jsonb;
begin
  if not public.is_gm(cid) then raise exception 'Bare spillederen kan gjøre dette.'; end if;
  now_ms := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  for r in select id, data from characters where campaign_id = cid order by id for update loop
    j := coalesce(r.data -> 'jante', '{}'::jsonb);
    score := coalesce((j ->> 'score')::int, 0);
    s_start := coalesce((j ->> 'sessionStart')::int, score);
    s_max := coalesce((j ->> 'sessionMax')::int, score);
    letters := coalesce(j -> 'letters', '[]'::jsonb);

    -- 1. Brev for økta.
    if s_max > s_start then
      amount := 10 * s_max;
      letters := letters || jsonb_build_array(
        jsonb_build_object('id', gen_random_uuid()::text, 'amount', amount, 'paid', false, 't', now_ms));
      entries := jsonb_build_array(jsonb_build_object('t', now_ms, 'delta', 0, 'note', format('Økta er over. Brev fra Skatteetaten: %s kr', amount), 'gm', true));
    else
      amount := null;
      entries := jsonb_build_array(jsonb_build_object('t', now_ms, 'delta', 0, 'note', 'Økta er over. Ingen brev.', 'gm', true));
    end if;

    -- 2. Ubetalte brev eldre enn en uke: +1 avvik per brev, én gang.
    overdue := 0; l := '[]'::jsonb;
    for x in select e.v from jsonb_array_elements(letters) with ordinality as e(v, ord) order by e.ord loop
      if not coalesce((x ->> 'paid')::boolean, false)
         and not coalesce((x ->> 'overdue')::boolean, false)
         and coalesce((x ->> 't')::bigint, now_ms) < now_ms - week_ms then
        x := x || jsonb_build_object('overdue', true);
        overdue := overdue + 1;
      end if;
      l := l || jsonb_build_array(x);
    end loop;
    letters := l;
    if overdue > 0 then
      entries := entries || jsonb_build_array(jsonb_build_object('t', now_ms, 'delta', least(10, score + overdue) - score,
        'note', case when overdue = 1 then 'Ubetalt bot i over en uke' else format('%s ubetalte bøter i over en uke', overdue) end, 'gm', true));
      score := least(10, score + overdue);
    end if;

    j := j || jsonb_build_object('score', score, 'sessionStart', score, 'sessionMax', score, 'letters', letters,
      'log', coalesce(j -> 'log', '[]'::jsonb) || entries);
    update characters set data = jsonb_set(r.data, '{jante}', j) where id = r.id;
    result := result || jsonb_build_array(jsonb_build_object('id', r.id, 'name', r.data ->> 'name',
      'amount', amount, 'overdue', overdue, 'score', score));
  end loop;
  insert into sessions (campaign_id, summary) values (cid, result);
  return result;
end $$;

revoke execute on function public.gm_end_session(uuid) from public, anon;
grant execute on function public.gm_end_session(uuid) to authenticated;
