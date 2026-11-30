-- 059: kad je korisnik zadnji put bio online i koju verziju aplikacije ima. Upisuje SAMO vlasnik (aplikacija javlja
-- svakih nekoliko minuta dok je otvorena); VRIJEME postavlja server, klijent ga ne može lažirati. Čita vlasnik i
-- administrator; ni drugi lovci ni vodstvo. Idempotentno; zavisi samo od 001 (je_admin, je_odobren).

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

alter table public.aktivnost enable row level security;
drop policy if exists samo_odobreni on public.aktivnost;
create policy samo_odobreni on public.aktivnost as restrictive for all to authenticated
  using (public.je_odobren()) with check (public.je_odobren());
drop policy if exists citanje on public.aktivnost;
create policy citanje on public.aktivnost for select to authenticated
  using (korisnik_id = auth.uid() or public.je_admin());
drop policy if exists unos on public.aktivnost;
create policy unos on public.aktivnost for insert to authenticated with check (korisnik_id = auth.uid());
drop policy if exists izmjena on public.aktivnost;
create policy izmjena on public.aktivnost for update to authenticated
  using (korisnik_id = auth.uid()) with check (korisnik_id = auth.uid());

revoke all on public.aktivnost from anon;
revoke delete, truncate on public.aktivnost from authenticated;
grant select, insert, update on public.aktivnost to authenticated;
