-- 060: ko smije vidjeti zadnje prijave (aktivnost, 059). Odluka vlasnika: samo jedan označen korisnik (ne svi administratori
-- i ne predsjednik). Oznaku postavlja administrator (uloga se nikad ne izvodi iz imena). Idempotentno; zavisi samo od 001 i 059.

create table if not exists public.aktivnost_pregled (
  korisnik_id uuid primary key references public.korisnici (id) on delete cascade,
  postavio uuid references public.korisnici (id) on delete set null,
  created_at timestamptz not null default now()
);

create or replace function public.smije_vidjeti_aktivnost()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and exists (select 1 from public.aktivnost_pregled where korisnik_id = auth.uid());
$$;
revoke execute on function public.smije_vidjeti_aktivnost() from public, anon;
grant execute on function public.smije_vidjeti_aktivnost() to authenticated;

alter table public.aktivnost_pregled enable row level security;
drop policy if exists samo_odobreni on public.aktivnost_pregled;
create policy samo_odobreni on public.aktivnost_pregled as restrictive for all to authenticated
  using (public.je_odobren()) with check (public.je_odobren());
drop policy if exists citanje on public.aktivnost_pregled;
create policy citanje on public.aktivnost_pregled for select to authenticated
  using (korisnik_id = auth.uid() or public.je_admin());
drop policy if exists unos on public.aktivnost_pregled;
create policy unos on public.aktivnost_pregled for insert to authenticated with check (public.je_admin());
drop policy if exists brisanje on public.aktivnost_pregled;
create policy brisanje on public.aktivnost_pregled for delete to authenticated using (public.je_admin());
revoke all on public.aktivnost_pregled from anon;
revoke update, truncate on public.aktivnost_pregled from authenticated;
grant select, insert, delete on public.aktivnost_pregled to authenticated;

-- Tuđu aktivnost čita samo označeni korisnik (vlasnik i dalje vidi svoju).
do $$
begin
  if to_regclass('public.aktivnost') is not null then
    drop policy if exists citanje on public.aktivnost;
    create policy citanje on public.aktivnost for select to authenticated
      using (korisnik_id = auth.uid() or public.smije_vidjeti_aktivnost());
  end if;
end $$;
