-- Oslo 2075: tilgang for innloggede brukere til tabellene og funksjonene.
-- Nye Supabase-prosjekter gir ikke dette automatisk, og uten det kommer feilen
-- «permission denied for table characters». Tilgangsreglene (RLS) bestemmer fortsatt hvilke rader hver bruker ser.
-- Lim inn hele fila i Supabase → SQL Editor → Run. Den kan kjøres flere ganger.

grant usage on schema public to authenticated;

grant select, insert, update, delete on public.characters to authenticated;
grant select, insert, update, delete on public.campaigns to authenticated;
grant select, delete on public.campaign_members to authenticated;
grant select, insert, update, delete on public.gm_notes to authenticated;

grant execute on function public.is_member(uuid) to authenticated;
grant execute on function public.is_gm(uuid) to authenticated;
grant execute on function public.join_campaign(text, text) to authenticated;

-- Spilleder-funksjonene finnes bare hvis 002_gm.sql er kjørt.
do $$ begin
  if to_regprocedure('public.gm_adjust_jante(uuid, uuid[], integer, text)') is not null then
    grant execute on function public.gm_adjust_jante(uuid, uuid[], integer, text) to authenticated;
  end if;
  if to_regprocedure('public.gm_end_session(uuid)') is not null then
    grant execute on function public.gm_end_session(uuid) to authenticated;
  end if;
end $$;
