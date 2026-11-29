-- Lov se uvijek odvija na nivou grupe. Uz grupovođu, lov za grupu mogu napraviti i viši u lancu BEZ njegovog dopuštenja
-- (grupovođa ne može doći taj dan, administrativni razlozi): lovovođa sekcije (grupe svoje sekcije), lovovođa revira
-- (sve sekcije revira), lovovođa društva, predsjednik i admin (sve). Zavisi od 045 (grupe, drustvo_uloge).
create or replace function public.moze_praviti_lov(p_revir uuid, p_sekcija uuid, p_grupa uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.je_odobren() and (
    public.je_admin()
    or public.je_vodja_revira(p_revir)
    or exists (select 1 from public.drustvo_uloge u where u.korisnik_id = auth.uid() and u.uloga in ('lovovodja_drustva', 'predsjednik'))
    or (p_sekcija is not null and public.moze_upravljati_sekcijom(p_sekcija)
        and exists (select 1 from public.sekcije s where s.id = p_sekcija and s.revir_id = p_revir))
    or (p_grupa is not null and p_sekcija is not null
        and exists (select 1 from public.grupe g join public.sekcije s on s.id = g.sekcija_id
                     where g.id = p_grupa and g.sekcija_id = p_sekcija and s.revir_id = p_revir and g.grupovodja_id = auth.uid())));
$$;
revoke execute on function public.moze_praviti_lov(uuid, uuid, uuid) from public, anon;
grant execute on function public.moze_praviti_lov(uuid, uuid, uuid) to authenticated;
