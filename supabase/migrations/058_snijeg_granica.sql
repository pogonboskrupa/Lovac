-- 058: granica visine snijega (cm) iznad koje, po propisu, nastupa lovostaj. Vrijednost unosi ADMIN;
-- ovdje se ne upisuje nikakav broj. vrsta_kod null = opšta granica. Zavisi samo od 003.
create or replace function public.zapisi_izmjenu()
returns trigger
language plpgsql
as $$
begin
  new.promijenio := auth.uid();
  new.promijenjeno := now();
  return new;
end;
$$;

create table if not exists public.snijeg_granica (
  id uuid primary key default gen_random_uuid(),
  vrsta_kod text references public.vrste (kod),
  visina_cm int not null check (visina_cm between 1 and 500),
  napomena text,
  izvor text,
  redoslijed int not null default 0,
  aktivno boolean not null default true,
  promijenio uuid,
  promijenjeno timestamptz not null default now()
);

alter table public.snijeg_granica enable row level security;
drop trigger if exists izmjena on public.snijeg_granica;
create trigger izmjena before insert or update on public.snijeg_granica
  for each row execute function public.zapisi_izmjenu();

drop policy if exists samo_odobreni on public.snijeg_granica;
create policy samo_odobreni on public.snijeg_granica as restrictive for all to authenticated
  using (public.je_odobren()) with check (public.je_odobren());
drop policy if exists citanje on public.snijeg_granica;
create policy citanje on public.snijeg_granica for select to authenticated using (true);
drop policy if exists admin_unos on public.snijeg_granica;
create policy admin_unos on public.snijeg_granica for insert to authenticated with check (public.je_admin());
drop policy if exists admin_izmjena on public.snijeg_granica;
create policy admin_izmjena on public.snijeg_granica for update to authenticated
  using (public.je_admin()) with check (public.je_admin());

revoke all on public.snijeg_granica from anon;
revoke delete, truncate on public.snijeg_granica from authenticated;
grant select, insert, update on public.snijeg_granica to authenticated;
