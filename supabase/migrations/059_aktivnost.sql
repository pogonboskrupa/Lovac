-- 059: kad je korisnik zadnji put bio online i koju verziju aplikacije ima. Upisuje SAMO vlasnik (aplikacija javlja
-- svakih nekoliko minuta dok je otvorena); VRIJEME postavlja server, klijent ga ne može lažirati. Čita vlasnik i korisnik kojeg označi
-- administrator (060); ni drugi lovci ni vodstvo. Idempotentno; zavisi samo od 001 (je_admin, je_odobren).

create table if not exists public.aktivnost (
  korisnik_id uuid primary key references public.korisnici (id) on delete cascade,
  zadnje_online timestamptz not null default now(),
  verzija text,
  platforma text
);

create or replace function public.zapisi_aktivnost()
returns trigger
language plpgsql
as $$
begin
  new.korisnik_id := coalesce(auth.uid(), new.korisnik_id);
  new.zadnje_online := clock_timestamp();
  new.verzija := left(new.verzija, 20);
  new.platforma := left(new.platforma, 20);
  return new;
end;
$$;

drop trigger if exists zapisi_aktivnost on public.aktivnost;
create trigger zapisi_aktivnost before insert or update on public.aktivnost
  for each row execute function public.zapisi_aktivnost();

-- Aktivnost vidi samo administrator i predsjednik društva (ne lovočuvari ni lovovođe). Tabela drustvo_uloge (045) možda
-- još ne postoji, pa se provjerava dinamički: bez nje predsjednika nema.
create or replace function public.je_predsjednik_aktivnost()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare r boolean := false;
begin
  if auth.uid() is null or to_regclass('public.drustvo_uloge') is null then return false; end if;
  execute 'select exists (select 1 from public.drustvo_uloge where korisnik_id = $1 and uloga = ''predsjednik'')' into r using auth.uid();
  return coalesce(r, false);
end;
$$;
revoke execute on function public.je_predsjednik_aktivnost() from public, anon;
grant execute on function public.je_predsjednik_aktivnost() to authenticated;

alter table public.aktivnost enable row level security;
drop policy if exists samo_odobreni on public.aktivnost;
create policy samo_odobreni on public.aktivnost as restrictive for all to authenticated
  using (public.je_odobren()) with check (public.je_odobren());
drop policy if exists citanje on public.aktivnost;
-- Tuđu aktivnost čita samo korisnik kojeg označi administrator (060, `smije_vidjeti_aktivnost`); bez 060 samo vlasnik.
do $$
begin
  if to_regprocedure('public.smije_vidjeti_aktivnost()') is not null then
    create policy citanje on public.aktivnost for select to authenticated
      using (korisnik_id = auth.uid() or public.smije_vidjeti_aktivnost());
  else
    create policy citanje on public.aktivnost for select to authenticated using (korisnik_id = auth.uid());
  end if;
end $$;
drop policy if exists unos on public.aktivnost;
create policy unos on public.aktivnost for insert to authenticated with check (korisnik_id = auth.uid());
drop policy if exists izmjena on public.aktivnost;
create policy izmjena on public.aktivnost for update to authenticated
  using (korisnik_id = auth.uid()) with check (korisnik_id = auth.uid());

revoke all on public.aktivnost from anon;
revoke delete, truncate on public.aktivnost from authenticated;
grant select, insert, update on public.aktivnost to authenticated;
