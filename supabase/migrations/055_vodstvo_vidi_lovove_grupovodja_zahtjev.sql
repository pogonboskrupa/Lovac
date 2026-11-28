-- 055: (1) vodstvo (administrator, predsjednik, lovočuvari, lovovođe svih nivoa) vidi SVAKI lov U TOKU (raspored, pozicije,
-- trag), ne samo lovove svog revira; (2) novi grupovođa se može sam registrovati: zahtjev se bilježi u `zahtjevi_grupovodje`,
-- a odobrava ga vodstvo kroz `odobri_grupovodju` (nalog + prijem u sekciju + nova grupa sa njim kao grupovođom).
-- Zavisi od 045 (drustvo_uloge, grupe, moze_upravljati_grupama). Idempotentno.

create or replace function public.vodstvo_svih_lovova()
returns boolean language sql stable security definer set search_path = public as $$
  select public.je_odobren() and (
    public.je_admin()
    or exists (select 1 from public.drustvo_uloge d where d.korisnik_id = auth.uid())
    or exists (select 1 from public.revir_vodje v where v.korisnik_id = auth.uid())
    or exists (select 1 from public.revir_lovocuvari r where r.korisnik_id = auth.uid())
    or exists (select 1 from public.sekcije s where s.aktivno and (s.grupovodja_id = auth.uid() or s.lovocuvar_id = auth.uid())));
$$;

-- Lov U TOKU vidi cijelo vodstvo; ostale lovove (planirane, završene) kao i prije samo opseg: udruženje = svi, revir = taj revir.
create or replace function public.moze_nadzirati_lov(p_lov uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.je_odobren() and exists (
    select 1 from public.lovovi l
     where l.id = p_lov
       and (public.je_admin()
            or exists (select 1 from public.drustvo_uloge d where d.korisnik_id = auth.uid())
            or (l.revir_id is not null and (public.je_vodja_revira(l.revir_id) or public.je_lovocuvar_revira(l.revir_id)))
            or (l.status = 'u_toku' and public.vodstvo_svih_lovova())));
$$;
revoke execute on function public.vodstvo_svih_lovova(), public.moze_nadzirati_lov(uuid) from public, anon;
grant execute on function public.vodstvo_svih_lovova(), public.moze_nadzirati_lov(uuid) to authenticated;

-- ---------- zahtjev za ulogu grupovođe ----------
create table if not exists public.zahtjevi_grupovodje (
  korisnik_id uuid primary key default auth.uid() references public.korisnici (id) on delete cascade,
  sekcija_id uuid not null references public.sekcije (id) on delete cascade,
  created_at timestamptz not null default now()
);

create or replace function public.odlucuje_o_grupovodji(p_sekcija uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.je_odobren() and (
    public.moze_upravljati_grupama(p_sekcija)
    or exists (select 1 from public.drustvo_uloge d where d.korisnik_id = auth.uid()));
$$;

alter table public.zahtjevi_grupovodje enable row level security;
drop policy if exists samo_odobreni on public.zahtjevi_grupovodje;
create policy samo_odobreni on public.zahtjevi_grupovodje as restrictive for all to authenticated
  using (public.je_odobren()) with check (public.je_odobren());
revoke all on public.zahtjevi_grupovodje from anon, authenticated;
grant select, insert, delete on public.zahtjevi_grupovodje to authenticated;
drop policy if exists citanje on public.zahtjevi_grupovodje;
create policy citanje on public.zahtjevi_grupovodje for select to authenticated
  using (korisnik_id = auth.uid() or public.odlucuje_o_grupovodji(sekcija_id));
drop policy if exists unos on public.zahtjevi_grupovodje;
create policy unos on public.zahtjevi_grupovodje for insert to authenticated
  with check (korisnik_id = auth.uid());
drop policy if exists brisanje on public.zahtjevi_grupovodje;
create policy brisanje on public.zahtjevi_grupovodje for delete to authenticated
  using (korisnik_id = auth.uid() or public.odlucuje_o_grupovodji(sekcija_id));

create or replace function public.odobri_grupovodju(p_korisnik uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_sek uuid;
  v_grupa uuid;
begin
  select z.sekcija_id into v_sek from public.zahtjevi_grupovodje z where z.korisnik_id = p_korisnik;
  if v_sek is null then
    raise exception 'Nema zahtjeva za grupovođu' using errcode = 'P0002';
  end if;
  if not public.odlucuje_o_grupovodji(v_sek) then
    raise exception 'Nemaš pravo odobriti grupovođu' using errcode = '42501';
  end if;
  -- prijem u sekciju (okidač 026 tada trajno odobrava nalog); bez reda ga pravimo, sa redom ga odobravamo
  insert into public.sekcija_clanovi (sekcija_id, korisnik_id, status) values (v_sek, p_korisnik, 'odobren')
    on conflict (sekcija_id, korisnik_id) do update set status = 'odobren';
  update public.korisnici set odobren = true, probni_do = null where id = p_korisnik and not odobren;
  select g.id into v_grupa from public.grupe g where g.sekcija_id = v_sek and g.grupovodja_id = p_korisnik;
  if v_grupa is null then
    insert into public.grupe (sekcija_id, grupovodja_id) values (v_sek, p_korisnik) returning id into v_grupa;
  end if;
  update public.sekcija_clanovi set grupa_id = v_grupa, zeljena_grupa_id = null
   where sekcija_id = v_sek and korisnik_id = p_korisnik;
  delete from public.zahtjevi_grupovodje where korisnik_id = p_korisnik;
end $$;
revoke execute on function public.odlucuje_o_grupovodji(uuid), public.odobri_grupovodju(uuid) from public, anon;
grant execute on function public.odlucuje_o_grupovodji(uuid), public.odobri_grupovodju(uuid) to authenticated;
