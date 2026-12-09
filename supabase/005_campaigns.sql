-- Oslo 2075: styring av kampanjer. Ny invitasjonskode, fjerne en spiller, gå ut av en kampanje, endre navnet sitt.
-- Kjør schema.sql og 002–004 først. Lim så inn hele denne fila i Supabase → SQL Editor → Run.
-- Den kan kjøres flere ganger uten å ødelegge noe.
-- (Å endre navnet på kampanjen og slette den går allerede via tilgangsreglene i schema.sql.)

-- Ny invitasjonskode. Den gamle slutter å virke; de som er med, blir værende.
create or replace function public.gm_new_invite_code(cid uuid) returns text
language plpgsql security definer set search_path = public as $$
declare code text;
begin
  if not public.is_gm(cid) then raise exception 'Bare spillederen kan gjøre dette.'; end if;
  loop
    code := upper(substr(encode(gen_random_bytes(6), 'hex'), 1, 8));
    exit when not exists (select 1 from campaigns where invite_code = code);
  end loop;
  update campaigns set invite_code = code where id = cid;
  return code;
end $$;

-- Fjern en spiller. Karakterene til spilleren løsnes fra kampanjen, men slettes ikke.
create or replace function public.gm_remove_player(cid uuid, player uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.is_gm(cid) then raise exception 'Bare spillederen kan gjøre dette.'; end if;
  if player = auth.uid() then raise exception 'Du kan ikke fjerne deg selv. Slett kampanjen i stedet.'; end if;
  update characters set campaign_id = null where campaign_id = cid and owner_id = player;
  get diagnostics n = row_count;
  delete from campaign_members where campaign_id = cid and user_id = player and role = 'player';
  return n;
end $$;

-- Gå ut av en kampanje som spiller. Karakterene dine løsnes fra kampanjen.
create or replace function public.leave_campaign(cid uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is null then raise exception 'Du må være logget inn.'; end if;
  if public.is_gm(cid) then raise exception 'Spillederen kan ikke gå ut av kampanjen. Slett den i stedet.'; end if;
  if not public.is_member(cid) then raise exception 'Du er ikke med i kampanjen.'; end if;
  update characters set campaign_id = null where campaign_id = cid and owner_id = auth.uid();
  get diagnostics n = row_count;
  delete from campaign_members where campaign_id = cid and user_id = auth.uid();
  return n;
end $$;

-- Endre navnet ditt, slik spillederen og de andre ser det.
create or replace function public.set_display_name(cid uuid, name text) returns text
language plpgsql security definer set search_path = public as $$
declare clean text := btrim(coalesce(name, ''));
begin
  if char_length(clean) not between 1 and 40 then raise exception 'Navnet må ha mellom 1 og 40 tegn.'; end if;
  update campaign_members set display_name = clean where campaign_id = cid and user_id = auth.uid();
  if not found then raise exception 'Du er ikke med i kampanjen.'; end if;
  return clean;
end $$;

revoke execute on function public.gm_new_invite_code(uuid) from public, anon;
revoke execute on function public.gm_remove_player(uuid, uuid) from public, anon;
revoke execute on function public.leave_campaign(uuid) from public, anon;
revoke execute on function public.set_display_name(uuid, text) from public, anon;
grant execute on function public.gm_new_invite_code(uuid) to authenticated;
grant execute on function public.gm_remove_player(uuid, uuid) to authenticated;
grant execute on function public.leave_campaign(uuid) to authenticated;
grant execute on function public.set_display_name(uuid, text) to authenticated;
