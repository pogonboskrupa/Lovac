-- Trag kretanja u lovu: tačke snimljene bez signala stižu poslije (i poslije kraja lova), a server ih čuva najviše 5 dana.
-- 1) Lovac koji je učesnik smije poslati svoje tačke dok lov traje ILI do 5 dana poslije kraja lova (prije je trebalo da lov bude u toku,
--    pa je trag snimljen bez veze propadao ako se lov završi prije povratka signala).
-- 2) `ocisti_stare_tragove()` briše tačke starije od 5 dana (`lov_tragovi_rok()` je jedino mjesto za promjenu roka); zove ga klijent jednom dnevno.
-- Zavisi samo od 006/007/017 (vidi_lov, je_ucesnik, lov_u_toku, lov_tragovi, lovovi.kraj).
create or replace function public.lov_tragovi_rok()
returns interval language sql immutable as $$ select interval '5 days' $$;

create or replace function public.lov_trag_moze_slati(p_lov uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.lov_u_toku(p_lov) or exists (
    select 1 from public.lovovi l
     where l.id = p_lov and l.status = 'zavrsen' and l.kraj is not null and l.kraj > now() - public.lov_tragovi_rok());
$$;

drop policy if exists unos on public.lov_tragovi;
create policy unos on public.lov_tragovi for insert to authenticated
  with check (korisnik_id = auth.uid() and public.je_ucesnik(lov_id) and public.lov_trag_moze_slati(lov_id)
              and t > now() - public.lov_tragovi_rok());

create or replace function public.ocisti_stare_tragove()
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not public.je_odobren() then raise exception 'Nema pristupa' using errcode = '42501'; end if;
  delete from public.lov_tragovi where t < now() - public.lov_tragovi_rok();
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke execute on function public.lov_tragovi_rok(), public.lov_trag_moze_slati(uuid), public.ocisti_stare_tragove() from public, anon;
grant execute on function public.lov_tragovi_rok(), public.lov_trag_moze_slati(uuid), public.ocisti_stare_tragove() to authenticated;
