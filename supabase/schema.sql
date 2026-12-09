-- Oslo 2075: database for innbyggerprofilene.
-- Lim inn hele fila i Supabase → SQL Editor → Run. Den kan kjøres flere ganger uten å ødelegge noe.

create extension if not exists pgcrypto;

-- ---------- tabeller ----------
create table if not exists public.campaigns (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  gm_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  invite_code text not null unique default upper(substr(encode(gen_random_bytes(6), 'hex'), 1, 8)),
  created_at timestamptz not null default now()
);

create table if not exists public.campaign_members (
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'player' check (role in ('gm', 'player')),
  display_name text,
  joined_at timestamptz not null default now(),
  primary key (campaign_id, user_id)
);

create table if not exists public.characters (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  campaign_id uuid references public.campaigns (id) on delete set null,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create index if not exists characters_owner_idx on public.characters (owner_id);
create index if not exists characters_campaign_idx on public.characters (campaign_id);

create table if not exists public.gm_notes (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  character_id uuid references public.characters (id) on delete cascade,
  body text not null default '',
  updated_at timestamptz not null default now()
);

-- ---------- hjelpefunksjoner (security definer, så reglene ikke går i ring) ----------
create or replace function public.is_member(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from campaign_members where campaign_id = cid and user_id = auth.uid());
$$;

create or replace function public.is_gm(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from campaign_members where campaign_id = cid and user_id = auth.uid() and role = 'gm');
$$;

-- Den som lager en kampanje, blir spilleder i den.
create or replace function public.add_gm_membership() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into campaign_members (campaign_id, user_id, role) values (new.id, new.gm_id, 'gm')
  on conflict do nothing;
  return new;
end $$;
drop trigger if exists campaigns_add_gm on public.campaigns;
create trigger campaigns_add_gm after insert on public.campaigns
  for each row execute function public.add_gm_membership();

-- Bli med i en kampanje med invitasjonskoden.
create or replace function public.join_campaign(code text, name text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  if auth.uid() is null then raise exception 'Du må være logget inn.'; end if;
  select id into cid from campaigns where invite_code = upper(trim(code));
  if cid is null then raise exception 'Fant ingen kampanje med den koden.'; end if;
  insert into campaign_members (campaign_id, user_id, role, display_name)
  values (cid, auth.uid(), 'player', name)
  on conflict (campaign_id, user_id) do update set display_name = coalesce(excluded.display_name, campaign_members.display_name);
  return cid;
end $$;

-- Hold updated_at oppdatert.
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at = now(); return new; end $$;
drop trigger if exists characters_touch on public.characters;
create trigger characters_touch before update on public.characters
  for each row execute function public.touch_updated_at();
drop trigger if exists gm_notes_touch on public.gm_notes;
create trigger gm_notes_touch before update on public.gm_notes
  for each row execute function public.touch_updated_at();

-- ---------- tilgangsregler ----------
alter table public.campaigns enable row level security;
alter table public.campaign_members enable row level security;
alter table public.characters enable row level security;
alter table public.gm_notes enable row level security;

drop policy if exists "campaigns: medlemmer ser" on public.campaigns;
create policy "campaigns: medlemmer ser" on public.campaigns
  for select to authenticated using (gm_id = auth.uid() or public.is_member(id));
drop policy if exists "campaigns: alle innloggede kan lage" on public.campaigns;
create policy "campaigns: alle innloggede kan lage" on public.campaigns
  for insert to authenticated with check (gm_id = auth.uid());
drop policy if exists "campaigns: spilleder endrer" on public.campaigns;
create policy "campaigns: spilleder endrer" on public.campaigns
  for update to authenticated using (gm_id = auth.uid()) with check (gm_id = auth.uid());
drop policy if exists "campaigns: spilleder sletter" on public.campaigns;
create policy "campaigns: spilleder sletter" on public.campaigns
  for delete to authenticated using (gm_id = auth.uid());

drop policy if exists "members: medlemmer ser hverandre" on public.campaign_members;
create policy "members: medlemmer ser hverandre" on public.campaign_members
  for select to authenticated using (public.is_member(campaign_id));
drop policy if exists "members: gå ut eller bli fjernet" on public.campaign_members;
create policy "members: gå ut eller bli fjernet" on public.campaign_members
  for delete to authenticated using (user_id = auth.uid() or public.is_gm(campaign_id));

drop policy if exists "characters: eier og spilleder ser" on public.characters;
create policy "characters: eier og spilleder ser" on public.characters
  for select to authenticated using (owner_id = auth.uid() or (campaign_id is not null and public.is_gm(campaign_id)));
drop policy if exists "characters: eier lager" on public.characters;
create policy "characters: eier lager" on public.characters
  for insert to authenticated with check (owner_id = auth.uid() and (campaign_id is null or public.is_member(campaign_id)));
drop policy if exists "characters: eier og spilleder endrer" on public.characters;
create policy "characters: eier og spilleder endrer" on public.characters
  for update to authenticated
  using (owner_id = auth.uid() or (campaign_id is not null and public.is_gm(campaign_id)))
  with check (campaign_id is null or public.is_member(campaign_id) or public.is_gm(campaign_id));
drop policy if exists "characters: eier sletter" on public.characters;
create policy "characters: eier sletter" on public.characters
  for delete to authenticated using (owner_id = auth.uid());

drop policy if exists "gm_notes: bare spilleder" on public.gm_notes;
create policy "gm_notes: bare spilleder" on public.gm_notes
  for all to authenticated using (public.is_gm(campaign_id)) with check (public.is_gm(campaign_id));

grant execute on function public.join_campaign(text, text) to authenticated;
