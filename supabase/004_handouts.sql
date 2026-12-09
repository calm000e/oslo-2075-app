-- Oslo 2075: dokumenter (handouts) som spillederen skriver og deler med mannskapet eller én spiller.
-- Kjør schema.sql, 002_gm.sql og 003_grants.sql først. Lim så inn hele denne fila i Supabase → SQL Editor → Run.
-- Den kan kjøres flere ganger uten å ødelegge noe.
--
-- Et dokument er hemmelig til spillederen deler det: spillerne kan bare lese rader der unlocked_at er satt,
-- og bare hvis de er med i kampanjen og dokumentet er til alle (for_user er tom) eller til dem.

create table if not exists public.handouts (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  body text not null default '' check (char_length(body) <= 20000),
  for_user uuid references auth.users (id) on delete cascade,
  unlocked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists handouts_campaign_idx on public.handouts (campaign_id);

drop trigger if exists handouts_touch on public.handouts;
create trigger handouts_touch before update on public.handouts
  for each row execute function public.touch_updated_at();

alter table public.handouts enable row level security;

drop policy if exists "handouts: spilleder og de som har fått det, ser" on public.handouts;
create policy "handouts: spilleder og de som har fått det, ser" on public.handouts
  for select to authenticated using (
    public.is_gm(campaign_id)
    or (unlocked_at is not null and public.is_member(campaign_id) and (for_user is null or for_user = auth.uid()))
  );
drop policy if exists "handouts: spilleder lager" on public.handouts;
create policy "handouts: spilleder lager" on public.handouts
  for insert to authenticated with check (public.is_gm(campaign_id));
drop policy if exists "handouts: spilleder endrer" on public.handouts;
create policy "handouts: spilleder endrer" on public.handouts
  for update to authenticated using (public.is_gm(campaign_id)) with check (public.is_gm(campaign_id));
drop policy if exists "handouts: spilleder sletter" on public.handouts;
create policy "handouts: spilleder sletter" on public.handouts
  for delete to authenticated using (public.is_gm(campaign_id));

grant select, insert, update, delete on public.handouts to authenticated;
revoke all on public.handouts from anon;

-- Sanntid: et dokument dukker opp hos spillerne i det øyeblikket det deles.
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'handouts') then
    alter publication supabase_realtime add table public.handouts;
  end if;
end $$;
