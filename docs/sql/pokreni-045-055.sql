-- Pokreni u Supabase → SQL Editor odjednom (sve je idempotentno): migracije 045–055 redom.
-- Generisano iz supabase/migrations/. Bezbjedno za ponovno pokretanje.

-- ===== 045_hijerarhija.sql =====
-- 045: hijerarhija vodstva. Društvo: Lovovođa društva (1) i Lovočuvari (najviše 2, rade na cijelom području);
-- revir: Lovovođa revira (jedan po reviru; to je postojeći `revir_vodje`); sekcija: Lovovođa sekcije (`sekcije.grupovodja_id`);
-- ispod sekcije dolaze grupe sa grupovođom (grupa nema naziv, prepoznaje se po grupovođi); lovac je u jednoj grupi po sekciji.
-- Zavisi samo od 001–025; idempotentno.

-- ---------- uloge na nivou društva ----------
create table if not exists public.drustvo_uloge (
  korisnik_id uuid not null references public.korisnici (id) on delete cascade,
  uloga text not null check (uloga in ('lovocuvar', 'lovovodja_drustva', 'predsjednik')),
  primary key (korisnik_id, uloga)
);
-- Starija verzija ove migracije nije imala 'predsjednik': ograničenje se zamjenjuje (idempotentno).
alter table public.drustvo_uloge drop constraint if exists drustvo_uloge_uloga_check;
alter table public.drustvo_uloge add constraint drustvo_uloge_uloga_check check (uloga in ('lovocuvar', 'lovovodja_drustva', 'predsjednik'));

-- Najviše 2 lovočuvara i 1 lovovođa društva (isti korisnik ne broji dvaput).
create or replace function public.ogranici_drustvo_uloge()
returns trigger language plpgsql as $$
begin
  if new.uloga = 'lovocuvar' and (select count(*) from public.drustvo_uloge u where u.uloga = 'lovocuvar' and u.korisnik_id <> new.korisnik_id) >= 2 then
    raise exception 'Društvo može imati najviše 2 lovočuvara' using errcode = '23514';
  end if;
  if new.uloga = 'lovovodja_drustva' and (select count(*) from public.drustvo_uloge u where u.uloga = 'lovovodja_drustva' and u.korisnik_id <> new.korisnik_id) >= 1 then
    raise exception 'Društvo ima samo jednog lovovođu' using errcode = '23514';
  end if;
  if new.uloga = 'predsjednik' and (select count(*) from public.drustvo_uloge u where u.uloga = 'predsjednik' and u.korisnik_id <> new.korisnik_id) >= 1 then
    raise exception 'Društvo ima samo jednog predsjednika' using errcode = '23514';
  end if;
  return new;
end;
$$;
drop trigger if exists ogranici on public.drustvo_uloge;
create trigger ogranici before insert or update on public.drustvo_uloge
  for each row execute function public.ogranici_drustvo_uloge();

-- Jedan lovovođa po reviru (samo NOVI upisi; postojeći redovi se ne diraju).
create or replace function public.jedan_vodja_revira()
returns trigger language plpgsql as $$
begin
  if exists (select 1 from public.revir_vodje v where v.revir_id = new.revir_id and v.korisnik_id <> new.korisnik_id) then
    raise exception 'Revir već ima lovovođu; prvo ukloni postojećeg' using errcode = '23514';
  end if;
  return new;
end;
$$;
drop trigger if exists jedan on public.revir_vodje;
create trigger jedan before insert on public.revir_vodje
  for each row execute function public.jedan_vodja_revira();

-- ---------- provjere uloga ----------
create or replace function public.je_lovovodja_drustva()
returns boolean language sql stable security definer set search_path = public as $$
  select public.je_odobren() and exists (select 1 from public.drustvo_uloge u where u.korisnik_id = auth.uid() and u.uloga = 'lovovodja_drustva');
$$;

create or replace function public.je_lovocuvar_drustva()
returns boolean language sql stable security definer set search_path = public as $$
  select public.je_odobren() and exists (select 1 from public.drustvo_uloge u where u.korisnik_id = auth.uid() and u.uloga = 'lovocuvar');
$$;

-- Lovovođa revira (revir_vodje) ili neko iznad u lancu (lovovođa društva, admin).
create or replace function public.je_lovovodja_revira(p_revir uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.je_admin() or public.je_lovovodja_drustva() or public.je_vodja_revira(p_revir);
$$;

-- Lovočuvar: sada i oba lovočuvara društva (cijelo područje); stari po-revirski lovočuvari i dalje važe.
create or replace function public.je_lovocuvar_revira(p_revir uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.je_odobren() and (
    public.je_lovocuvar_drustva()
    or exists (select 1 from public.revir_lovocuvari r where r.revir_id = p_revir and r.korisnik_id = auth.uid())
    or exists (select 1 from public.sekcije s where s.revir_id = p_revir and s.lovocuvar_id = auth.uid()));
$$;

-- Rukovodstvo (kanal poruka): i sve nove uloge.
create or replace function public.je_rukovodstvo()
returns boolean language sql stable security definer set search_path = public as $$
  select public.je_odobren() and (
    public.je_admin()
    or public.je_lovocuvar_drustva()
    or public.je_lovovodja_drustva()
    or exists (select 1 from public.drustvo_uloge d where d.korisnik_id = auth.uid() and d.uloga = 'predsjednik')
    or exists (select 1 from public.revir_vodje v where v.korisnik_id = auth.uid())
    or exists (select 1 from public.grupovodje g where g.korisnik_id = auth.uid())
    or exists (select 1 from public.sekcije s where s.aktivno and (s.grupovodja_id = auth.uid() or s.lovocuvar_id = auth.uid()))
    or exists (select 1 from public.revir_lovocuvari r where r.korisnik_id = auth.uid()));
$$;

-- ---------- grupe ----------
create table if not exists public.grupe (
  id uuid primary key default gen_random_uuid(),
  sekcija_id uuid not null references public.sekcije (id) on delete cascade,
  grupovodja_id uuid not null references public.korisnici (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (sekcija_id, grupovodja_id)
);
create index if not exists grupe_sekcija on public.grupe (sekcija_id);

alter table public.sekcija_clanovi add column if not exists grupa_id uuid references public.grupe (id) on delete set null;

-- Ko smije praviti grupe i raspoređivati lovce: lovovođa sekcije, lovovođa revira, lovovođa društva, admin.
create or replace function public.moze_upravljati_grupama(p_sekcija uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.je_odobren() and (
    public.je_admin() or public.je_lovovodja_drustva()
    or exists (select 1 from public.sekcije s where s.id = p_sekcija and (s.grupovodja_id = auth.uid() or public.je_vodja_revira(s.revir_id))));
$$;

-- Lovac je u grupi iste sekcije u kojoj je član.
create or replace function public.provjeri_grupu_clana()
returns trigger language plpgsql as $$
begin
  if new.grupa_id is not null and not exists (select 1 from public.grupe g where g.id = new.grupa_id and g.sekcija_id = new.sekcija_id) then
    raise exception 'Grupa nije iz iste sekcije' using errcode = '23514';
  end if;
  return new;
end;
$$;
drop trigger if exists grupa_iste_sekcije on public.sekcija_clanovi;
create trigger grupa_iste_sekcije before insert or update of grupa_id, sekcija_id on public.sekcija_clanovi
  for each row execute function public.provjeri_grupu_clana();

-- ---------- RLS ----------
do $$
declare t text;
begin
  foreach t in array array['drustvo_uloge', 'grupe'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists samo_odobreni on public.%I', t);
    execute format('create policy samo_odobreni on public.%I as restrictive for all to authenticated using (public.je_odobren()) with check (public.je_odobren())', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke all on public.%I from authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- Ko su lovočuvari i lovovođa društva zna svaki član (lovac mora znati kome prijavljuje); mijenja samo admin.
drop policy if exists citanje on public.drustvo_uloge;
create policy citanje on public.drustvo_uloge for select to authenticated using (true);
drop policy if exists admin_pise on public.drustvo_uloge;
create policy admin_pise on public.drustvo_uloge for all to authenticated using (public.je_admin()) with check (public.je_admin());

-- Grupe vide članovi sekcije (i rukovodstvo iznad); prave ih i mijenjaju oni koji upravljaju grupama.
drop policy if exists citanje on public.grupe;
create policy citanje on public.grupe for select to authenticated using (public.je_clan_sekcije(sekcija_id) or public.moze_upravljati_grupama(sekcija_id) or public.je_rukovodstvo());
drop policy if exists upravljanje on public.grupe;
create policy upravljanje on public.grupe for all to authenticated
  using (public.moze_upravljati_grupama(sekcija_id)) with check (public.moze_upravljati_grupama(sekcija_id));

revoke execute on function public.je_lovovodja_drustva(), public.je_lovocuvar_drustva(), public.je_lovovodja_revira(uuid),
  public.moze_upravljati_grupama(uuid) from public, anon;
grant execute on function public.je_lovovodja_drustva(), public.je_lovocuvar_drustva(), public.je_lovovodja_revira(uuid),
  public.moze_upravljati_grupama(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Faza 2: grupovođa mora biti odobren član te sekcije; raspoređivanje lovca u grupu.
-- ---------------------------------------------------------------------------
create or replace function public.provjeri_grupovodju()
returns trigger language plpgsql as $$
begin
  if not exists (select 1 from public.sekcija_clanovi c
                  where c.sekcija_id = new.sekcija_id and c.korisnik_id = new.grupovodja_id and c.status = 'odobren') then
    raise exception 'Grupovođa mora biti odobren član sekcije' using errcode = '23514';
  end if;
  return new;
end;
$$;
drop trigger if exists grupovodja_clan on public.grupe;
create trigger grupovodja_clan before insert or update of grupovodja_id, sekcija_id on public.grupe
  for each row execute function public.provjeri_grupovodju();

-- Lovca u grupu (ili iz grupe, p_grupa = null) stavljaju oni koji upravljaju grupama (lovovođa sekcije, revira,
-- društva, admin) i grupovođa grupe u koju lovac ulazi / iz koje izlazi. Lovac je u jednoj grupi po sekciji (jedna kolona).
create or replace function public.dodijeli_grupu(p_sekcija uuid, p_korisnik uuid, p_grupa uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_stara uuid;
begin
  if not public.je_odobren() then raise exception 'Nema pristupa' using errcode = '42501'; end if;
  select c.grupa_id into v_stara from public.sekcija_clanovi c
   where c.sekcija_id = p_sekcija and c.korisnik_id = p_korisnik and c.status = 'odobren';
  if not found then raise exception 'Lovac nije odobren član sekcije' using errcode = '23514'; end if;
  if not (public.moze_upravljati_grupama(p_sekcija)
          or exists (select 1 from public.grupe g where g.grupovodja_id = auth.uid() and g.id in (coalesce(p_grupa, v_stara), coalesce(v_stara, p_grupa)))) then
    raise exception 'Nemaš pravo raspoređivati u grupe' using errcode = '42501';
  end if;
  update public.sekcija_clanovi set grupa_id = p_grupa where sekcija_id = p_sekcija and korisnik_id = p_korisnik;
end;
$$;
revoke execute on function public.dodijeli_grupu(uuid, uuid, uuid) from public, anon;
grant execute on function public.dodijeli_grupu(uuid, uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Faza 3: lov po grupi, dopuštenje grupovođe višima, prijem članova viših rukovodilaca.
-- ---------------------------------------------------------------------------
-- Dopuštenje grupovođe: bez njega lov za grupu ne organizuju lovovođa sekcije, lovovođa društva ni admin.
alter table public.grupe add column if not exists dozvola_visih boolean not null default false;
alter table public.lovovi add column if not exists grupa_id uuid references public.grupe (id) on delete set null;

-- Dopuštenje mijenja samo grupovođa te grupe (ne i oni koji grupu uređuju); nova grupa je uvijek bez dopuštenja.
create or replace function public.zastiti_dozvolu_grupe()
returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.dozvola_visih := false;
  elsif new.dozvola_visih is distinct from old.dozvola_visih and old.grupovodja_id is distinct from auth.uid() then
    new.dozvola_visih := old.dozvola_visih;
  end if;
  return new;
end;
$$;
drop trigger if exists dozvola_grupe on public.grupe;
create trigger dozvola_grupe before insert or update on public.grupe
  for each row execute function public.zastiti_dozvolu_grupe();

create or replace function public.dozvoli_visim(p_grupa uuid, p_dozvola boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.je_odobren() then raise exception 'Nema pristupa' using errcode = '42501'; end if;
  update public.grupe set dozvola_visih = p_dozvola where id = p_grupa and grupovodja_id = auth.uid();
  if not found then raise exception 'Samo grupovođa grupe daje dopuštenje' using errcode = '42501'; end if;
end;
$$;
revoke execute on function public.dozvoli_visim(uuid, boolean) from public, anon;
grant execute on function public.dozvoli_visim(uuid, boolean) to authenticated;

create or replace function public.provjeri_grupu_lova()
returns trigger language plpgsql as $$
begin
  if new.grupa_id is not null and not exists (select 1 from public.grupe g where g.id = new.grupa_id and g.sekcija_id = new.sekcija_id) then
    raise exception 'Grupa nije iz sekcije lova' using errcode = '23514';
  end if;
  return new;
end;
$$;
drop trigger if exists grupa_lova on public.lovovi;
create trigger grupa_lova before insert or update of grupa_id, sekcija_id on public.lovovi
  for each row execute function public.provjeri_grupu_lova();

-- Ko smije praviti/voditi lov: lovovođa revira uvijek u svom reviru; lov cijele sekcije lovovođa sekcije, lovovođa društva i admin;
-- lov grupe grupovođa te grupe, a viši (lovovođa sekcije, društva, admin) samo uz dopuštenje grupovođe.
create or replace function public.moze_praviti_lov(p_revir uuid, p_sekcija uuid, p_grupa uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.je_odobren() and (
    public.je_vodja_revira(p_revir)
    or (p_grupa is null and (public.je_admin() or public.je_lovovodja_drustva()
        or (p_sekcija is not null and public.moze_upravljati_sekcijom(p_sekcija)
            and exists (select 1 from public.sekcije s where s.id = p_sekcija and s.revir_id = p_revir))))
    or (p_grupa is not null and p_sekcija is not null
        and exists (select 1 from public.grupe g join public.sekcije s on s.id = g.sekcija_id
                     where g.id = p_grupa and g.sekcija_id = p_sekcija and s.revir_id = p_revir
                       and (g.grupovodja_id = auth.uid() or (g.dozvola_visih and public.moze_upravljati_grupama(p_sekcija))))));
$$;

create or replace function public.moze_organizovati(p_lov uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.lovovi l where l.id = p_lov and public.moze_praviti_lov(l.revir_id, l.sekcija_id, l.grupa_id));
$$;

drop policy if exists unos on public.lovovi;
create policy unos on public.lovovi for insert to authenticated
  with check (organizator_id = auth.uid() and public.moze_praviti_lov(revir_id, sekcija_id, grupa_id));
drop policy if exists izmjena on public.lovovi;
create policy izmjena on public.lovovi for update to authenticated
  using (public.moze_organizovati(id)) with check (public.moze_praviti_lov(revir_id, sekcija_id, grupa_id));

-- Članove prima svaki rukovodilac: lovovođa sekcije, lovovođa revira, lovovođa društva i admin
-- (raspoređivanje u grupu ide posebno, kroz dodijeli_grupu).
create or replace function public.moze_primati_clanove(p_sek uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.moze_upravljati_sekcijom(p_sek) or (public.je_odobren() and exists (
    select 1 from public.sekcije s where s.id = p_sek and (public.je_vodja_revira(s.revir_id) or public.je_lovovodja_drustva())));
$$;
revoke execute on function public.moze_praviti_lov(uuid, uuid, uuid), public.moze_primati_clanove(uuid) from public, anon;
grant execute on function public.moze_praviti_lov(uuid, uuid, uuid), public.moze_primati_clanove(uuid) to authenticated;

drop policy if exists citanje on public.sekcija_clanovi;
create policy citanje on public.sekcija_clanovi for select to authenticated using (
  korisnik_id = auth.uid()
  or public.moze_primati_clanove(sekcija_id)
  or public.je_lovocuvar_sekcije(sekcija_id)
  or (status = 'odobren' and public.je_clan_sekcije(sekcija_id)));
drop policy if exists unos on public.sekcija_clanovi;
create policy unos on public.sekcija_clanovi for insert to authenticated with check (
  (korisnik_id = auth.uid() and status = 'ceka') or public.moze_primati_clanove(sekcija_id));
drop policy if exists odobrenje on public.sekcija_clanovi;
create policy odobrenje on public.sekcija_clanovi for update to authenticated
  using (public.moze_primati_clanove(sekcija_id)) with check (public.moze_primati_clanove(sekcija_id));
drop policy if exists brisanje on public.sekcija_clanovi;
create policy brisanje on public.sekcija_clanovi for delete to authenticated
  using (korisnik_id = auth.uid() or public.moze_primati_clanove(sekcija_id));

-- ---------------------------------------------------------------------------
-- Lovac sam bira grupu: želja (`zeljena_grupa_id`), a upravljač/grupovođa odobrava (dodijeli_grupu).
-- Kad se članstvo u sekciji odobri, lovac odmah ulazi u grupu koju je izabrao.
-- ---------------------------------------------------------------------------
alter table public.sekcija_clanovi add column if not exists zeljena_grupa_id uuid references public.grupe (id) on delete set null;

-- Grupe jedne sekcije za onoga ko traži ulaz (čekanje ili član): samo ko vodi grupu, bez ičega drugog.
create or replace function public.javne_grupe(p_sekcija uuid)
returns table (id uuid, grupovodja text) language sql stable security definer set search_path = public as $$
  select g.id, trim(coalesce(k.ime, '') || ' ' || coalesce(k.prezime, ''))
    from public.grupe g join public.korisnici k on k.id = g.grupovodja_id
   where g.sekcija_id = p_sekcija and public.je_odobren()
     and exists (select 1 from public.sekcija_clanovi c where c.sekcija_id = p_sekcija and c.korisnik_id = auth.uid());
$$;

-- Lovac bira (ili povlači, p_grupa = null) SVOJU željenu grupu; grupa mora biti iz te sekcije.
create or replace function public.zeljena_grupa(p_sekcija uuid, p_grupa uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.je_odobren() then raise exception 'Nema pristupa' using errcode = '42501'; end if;
  if p_grupa is not null and not exists (select 1 from public.grupe g where g.id = p_grupa and g.sekcija_id = p_sekcija) then
    raise exception 'Grupa nije iz te sekcije' using errcode = '23514';
  end if;
  update public.sekcija_clanovi set zeljena_grupa_id = p_grupa where sekcija_id = p_sekcija and korisnik_id = auth.uid();
  if not found then raise exception 'Nisi član ni podnosilac zahtjeva u toj sekciji' using errcode = '42501'; end if;
end;
$$;
revoke execute on function public.javne_grupe(uuid), public.zeljena_grupa(uuid, uuid) from public, anon;
grant execute on function public.javne_grupe(uuid), public.zeljena_grupa(uuid, uuid) to authenticated;

-- Odobrenje članstva ubacuje lovca u željenu grupu (ako je izabrao, a još nije ni u jednoj).
create or replace function public.ubaci_u_zeljenu_grupu()
returns trigger language plpgsql as $$
begin
  if new.status = 'odobren' and old.status is distinct from 'odobren' and new.grupa_id is null and new.zeljena_grupa_id is not null then
    new.grupa_id := new.zeljena_grupa_id;
    new.zeljena_grupa_id := null;
  end if;
  return new;
end;
$$;
drop trigger if exists zeljena_grupa on public.sekcija_clanovi;
create trigger zeljena_grupa before update on public.sekcija_clanovi
  for each row execute function public.ubaci_u_zeljenu_grupu();

-- Dodjela grupe briše želju (odobreno ili preusmjereno).
create or replace function public.dodijeli_grupu(p_sekcija uuid, p_korisnik uuid, p_grupa uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_stara uuid; v_zelja uuid;
begin
  if not public.je_odobren() then raise exception 'Nema pristupa' using errcode = '42501'; end if;
  select c.grupa_id, c.zeljena_grupa_id into v_stara, v_zelja from public.sekcija_clanovi c
   where c.sekcija_id = p_sekcija and c.korisnik_id = p_korisnik and c.status = 'odobren';
  if not found then raise exception 'Lovac nije odobren član sekcije' using errcode = '23514'; end if;
  if not (public.moze_upravljati_grupama(p_sekcija)
          or exists (select 1 from public.grupe g where g.grupovodja_id = auth.uid() and g.id in (coalesce(p_grupa, v_stara), coalesce(v_stara, p_grupa)))) then
    raise exception 'Nemaš pravo raspoređivati u grupe' using errcode = '42501';
  end if;
  update public.sekcija_clanovi set grupa_id = p_grupa, zeljena_grupa_id = null where sekcija_id = p_sekcija and korisnik_id = p_korisnik;
end;
$$;

-- ===== 046_poruke_grupe.sql =====
-- Poruke GRUPE (hijerarhija: grupa je glavna jedinica lova). Isti sto `poruke`, kanal = 'grupa', bez sekcije, sa `grupa_id`.
-- Čitaju i pišu: odobreni članovi te grupe (uključujući grupovođu), lovovođa sekcije i viši u lancu (lovovođa revira,
-- lovovođa društva, admin — `moze_upravljati_grupama`) i lovočuvar revira. Kanal sekcije se NE mijenja: poruke grupe nikad
-- ne ulaze u razgovor cijele sekcije. Zavisi od 045 (tabela `grupe`). Idempotentno.

alter table public.poruke add column if not exists grupa_id uuid references public.grupe (id) on delete cascade;

alter table public.poruke drop constraint if exists poruke_kanal_provjera;
alter table public.poruke add constraint poruke_kanal_provjera check (
  (kanal = 'sekcija' and sekcija_id is not null and grupa_id is null)
  or (kanal = 'rukovodstvo' and sekcija_id is null and grupa_id is null)
  or (kanal = 'grupa' and sekcija_id is null and grupa_id is not null));
create index if not exists poruke_grupa_vrijeme on public.poruke (grupa_id, created_at);

create or replace function public.je_uz_grupu(p_grupa uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.je_odobren() and exists (
    select 1 from public.grupe g
     where g.id = p_grupa
       and (
         exists (select 1 from public.sekcija_clanovi c
                  where c.grupa_id = g.id and c.korisnik_id = auth.uid() and c.status = 'odobren')
         or g.grupovodja_id = auth.uid()
         or public.moze_upravljati_grupama(g.sekcija_id)
         or public.je_lovocuvar_sekcije(g.sekcija_id)));
$$;
revoke execute on function public.je_uz_grupu(uuid) from public, anon;
grant execute on function public.je_uz_grupu(uuid) to authenticated;

drop policy if exists citanje_grupe on public.poruke;
create policy citanje_grupe on public.poruke for select to authenticated
  using (kanal = 'grupa' and public.je_uz_grupu(grupa_id));
drop policy if exists unos_grupe on public.poruke;
create policy unos_grupe on public.poruke for insert to authenticated
  with check (kanal = 'grupa' and sekcija_id is null and autor_id = auth.uid() and public.je_uz_grupu(grupa_id));

-- ===== 047_prijave_grupa.sql =====
-- Prijavljeni ulov nosi grupu lovca (hijerarhija: grupa je glavna jedinica lova), pa lovovođa sekcije i viši vide ulov
-- po grupama. Odstrel u lovu (`lov_odstrel`) grupu ne dobija kolonu: ona se izvodi iz lova (`lovovi.grupa_id`).
-- Kolona je neobavezna i prijava se i dalje ne mijenja poslije slanja. Zavisi od 022 (ulov_prijave) i 045 (grupe). Idempotentno.

alter table public.ulov_prijave add column if not exists grupa_id uuid references public.grupe (id) on delete set null;
create index if not exists ulov_prijave_grupa_idx on public.ulov_prijave (grupa_id);

create or replace function public.cuvaj_ulov_prijavu()
returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.prijavljeno := now();
    new.povucena := false;
    return new;
  end if;
  if new.id <> old.id or new.lovac_id <> old.lovac_id or new.revir_id <> old.revir_id
     or new.sekcija_id is distinct from old.sekcija_id or new.lov_id is distinct from old.lov_id
     or new.grupa_id is distinct from old.grupa_id
     or new.vrsta <> old.vrsta or new.kategorija is distinct from old.kategorija
     or new.tezina is distinct from old.tezina or new.vrijeme <> old.vrijeme or new.prijavljeno <> old.prijavljeno then
    raise exception 'prijava se ne mijenja' using errcode = '42501';
  end if;
  if old.povucena and not new.povucena then
    raise exception 'povucena prijava se ne vraca' using errcode = '42501';
  end if;
  return new;
end $$;

-- ===== 048_pregled_clanova.sql =====
-- Pregled svih članova (Meni → Članovi i grupe) za vodstvo društva. Ko smije vidjeti članove SEKCIJE (`sekcija_clanovi`):
-- administrator, predsjednik, oba lovočuvara udruženja, lovovođa udruženja (cijelo društvo), lovovođa revira i lovočuvar
-- revira (samo sekcije svog revira). Do sada su predsjednik i lovočuvari udruženja vidjeli samo vlastiti red, pa je
-- njihov pregled bio prazan. Zavisi od 045 (drustvo_uloge, je_vodja_revira). Idempotentno.

create or replace function public.moze_vidjeti_clanove(p_sek uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.je_odobren() and (
    public.je_admin()
    or public.je_lovovodja_drustva()
    or public.je_lovocuvar_drustva()
    or exists (select 1 from public.drustvo_uloge d where d.korisnik_id = auth.uid() and d.uloga = 'predsjednik')
    or exists (select 1 from public.sekcije s
                where s.id = p_sek
                  and (public.je_vodja_revira(s.revir_id) or public.je_lovocuvar_revira(s.revir_id))));
$$;
revoke execute on function public.moze_vidjeti_clanove(uuid) from public, anon;
grant execute on function public.moze_vidjeti_clanove(uuid) to authenticated;

drop policy if exists citanje on public.sekcija_clanovi;
create policy citanje on public.sekcija_clanovi for select to authenticated using (
  korisnik_id = auth.uid()
  or public.moze_primati_clanove(sekcija_id)
  or public.je_lovocuvar_sekcije(sekcija_id)
  or public.moze_vidjeti_clanove(sekcija_id)
  or (status = 'odobren' and public.je_clan_sekcije(sekcija_id)));

-- ===== 049_izvan_pregleda.sql =====
-- 049: korisnici koji koriste aplikaciju, ali se ne prikazuju u pregledima (Članovi i grupe, Struktura LD Grmeč).
-- Postavlja SAMO administrator (npr. administrator koji nije lovac, ili probni/testni nalog). Ne mijenja pristup, ulogu
-- ni vidljivost zapisa: samo se ne pojavljuje u spiskovima članova za vodstvo. Čitaju svi odobreni. Idempotentno;
-- zavisi samo od je_admin()/je_odobren() iz 001.

create table if not exists public.izvan_pregleda (
  korisnik_id uuid primary key references public.korisnici (id) on delete cascade,
  postavio uuid references public.korisnici (id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.izvan_pregleda enable row level security;
drop policy if exists samo_odobreni on public.izvan_pregleda;
create policy samo_odobreni on public.izvan_pregleda as restrictive for all to authenticated
  using (public.je_odobren()) with check (public.je_odobren());
revoke all on public.izvan_pregleda from anon;
revoke all on public.izvan_pregleda from authenticated;
grant select, insert, delete on public.izvan_pregleda to authenticated;

drop policy if exists citanje on public.izvan_pregleda;
create policy citanje on public.izvan_pregleda for select to authenticated using (public.je_odobren());
drop policy if exists unos on public.izvan_pregleda;
create policy unos on public.izvan_pregleda for insert to authenticated with check (public.je_admin());
drop policy if exists brisanje on public.izvan_pregleda;
create policy brisanje on public.izvan_pregleda for delete to authenticated using (public.je_admin());

-- ===== 050_nadzor_lova.sql =====
-- 050: vodstvo (predsjednik, lovočuvari i lovovođa udruženja, lovovođa i lovočuvar revira) vidi lovove u toku u svom opsegu:
-- raspored, pozicije lovaca dok lov traje i trag kretanja. Do sada su to vidjeli samo učesnici, organizatori, članovi sekcije
-- i administrator. Opseg: udruženje = svi lovovi; revir = lovovi tog revira. Ne mijenja ko smije pisati (pozicije, trag, odstrel).
-- Zavisi od 045 (drustvo_uloge, je_vodja_revira, je_lovocuvar_revira). Idempotentno.

create or replace function public.moze_nadzirati_lov(p_lov uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.je_odobren() and exists (
    select 1 from public.lovovi l
     where l.id = p_lov
       and (public.je_admin()
            or exists (select 1 from public.drustvo_uloge d where d.korisnik_id = auth.uid())
            or (l.revir_id is not null and (public.je_vodja_revira(l.revir_id) or public.je_lovocuvar_revira(l.revir_id)))));
$$;
revoke execute on function public.moze_nadzirati_lov(uuid) from public, anon;
grant execute on function public.moze_nadzirati_lov(uuid) to authenticated;

-- vidi_lov je osnova politika čitanja lova (raspored, pozicije dok traje, trag, tok, slike, odstrel): vodstvo se dodaje ovdje.
create or replace function public.vidi_lov(p_lov uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.je_ucesnik(p_lov) or public.moze_organizovati(p_lov) or exists (
    select 1 from public.lovovi l
     where l.id = p_lov and l.sekcija_id is not null and public.je_clan_sekcije(l.sekcija_id))
    or public.moze_nadzirati_lov(p_lov);
$$;

-- ===== 051_promjena_imena.sql =====
-- 051: promjena imena i prezimena. Mijenja ih sam korisnik (svoje) ili administrator (bilo čije), SAMO kroz funkciju
-- `promijeni_ime`: interni email za prijavu (ime.prezime[.nadimak]@lovci.grmec.app) se računa iz imena, pa se uz ime mijenja
-- i email u auth.users / auth.identities — inače bi se lovac poslije promjene imena nije mogao prijaviti. Email računa KLIJENT
-- (isti kod kao pri prijavi), server provjerava oblik i da ga nema drugi korisnik. Direktna izmjena imena, prezimena i
-- nadimka preko tabele je zabranjena (trigger). Zavisi samo od 001; sama dodaje probni_do jer ga zastiti_korisnika koristi.

alter table public.korisnici add column if not exists probni_do timestamptz;

create or replace function public.zastiti_korisnika()
returns trigger
language plpgsql
as $$
begin
  if current_user in ('anon', 'authenticated') and (
       new.id is distinct from old.id
    or new.is_admin is distinct from old.is_admin
    or new.odobren is distinct from old.odobren
    or new.probni_do is distinct from old.probni_do
    or new.drustvo_id is distinct from old.drustvo_id
    or new.promijenio is distinct from old.promijenio
    or new.promijenjeno is distinct from old.promijenjeno
    or new.created_at is distinct from old.created_at
  ) then
    raise exception 'Ulogu i odobrenje mijenja samo administrator'
      using errcode = '42501';
  end if;
  if current_user in ('anon', 'authenticated') and (
       new.ime is distinct from old.ime or new.prezime is distinct from old.prezime or new.nadimak is distinct from old.nadimak) then
    raise exception 'Ime se mijenja kroz promijeni_ime' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.promijeni_ime(p_korisnik uuid, p_ime text, p_prezime text, p_email text)
returns void
language plpgsql security definer
set search_path = public, auth
as $$
declare
  v_ime text := trim(coalesce(p_ime, ''));
  v_prezime text := trim(coalesce(p_prezime, ''));
begin
  if auth.uid() is null or not public.je_odobren() then
    raise exception 'Nije dozvoljeno' using errcode = '42501';
  end if;
  if p_korisnik is distinct from auth.uid() and not public.je_admin() then
    raise exception 'Tuđe ime mijenja samo administrator' using errcode = '42501';
  end if;
  if char_length(v_ime) not between 1 and 40 or char_length(v_prezime) not between 1 and 40 then
    raise exception 'Ime i prezime su obavezni (do 40 znakova)' using errcode = '22023';
  end if;
  if p_email !~ '^[a-z0-9-]+\.[a-z0-9-]+(\.[a-z0-9-]+)?@lovci\.grmec\.app$' then
    raise exception 'Neispravan interni email' using errcode = '22023';
  end if;
  if exists (select 1 from auth.users u where u.email = p_email and u.id <> p_korisnik) then
    raise exception 'Lovac sa tim imenom i prezimenom već postoji (dodaj nadimak / broj člana)' using errcode = '23505';
  end if;
  if not exists (select 1 from public.korisnici where id = p_korisnik) then
    raise exception 'Korisnik ne postoji' using errcode = 'P0002';
  end if;
  update public.korisnici set ime = v_ime, prezime = v_prezime where id = p_korisnik;
  update auth.users set email = p_email, updated_at = now() where id = p_korisnik;
  update auth.identities set identity_data = jsonb_set(coalesce(identity_data, '{}'::jsonb), '{email}', to_jsonb(p_email)), updated_at = now()
   where user_id = p_korisnik and provider = 'email';
end;
$$;
revoke execute on function public.promijeni_ime(uuid, text, text, text) from public, anon;
grant execute on function public.promijeni_ime(uuid, text, text, text) to authenticated;

-- ===== 052_vodstvo_pravi_sekcije.sql =====
-- 052: sekcije osim administratora mogu praviti i vodstvo: predsjednik, lovovođa udruženja (svaki revir) te lovovođa i
-- lovočuvar revira (svoj revir; lovočuvari udruženja važe za svaki revir kroz je_lovocuvar_revira). Do sada je to smio samo
-- administrator, lovočuvar revira i ovlašteni (grupovodje) za svoj revir. Zavisi od 045 (drustvo_uloge, je_lovovodja_drustva).
-- Mijenjanje sekcije (revir, lovovođa) i dalje provodi okidač zastiti_sekciju; ovdje se mijenja samo pravo UNOSA.

create or replace function public.moze_praviti_sekciju(p_revir uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.je_odobren() and (
    public.je_admin()
    or public.je_lovovodja_drustva()
    or public.je_lovocuvar_revira(p_revir)
    or public.je_vodja_revira(p_revir)
    or exists (select 1 from public.drustvo_uloge d where d.korisnik_id = auth.uid() and d.uloga = 'predsjednik'));
$$;
revoke execute on function public.moze_praviti_sekciju(uuid) from public, anon;
grant execute on function public.moze_praviti_sekciju(uuid) to authenticated;

drop policy if exists unos on public.sekcije;
create policy unos on public.sekcije for insert to authenticated with check (
  public.moze_praviti_sekciju(revir_id)
  or (public.je_grupovodja_revira(revir_id) and grupovodja_id = auth.uid()));

-- ===== 053_lokacija_grupe.sql =====
-- 053: dijeljenje lokacije (van lova) ide unutar GRUPE. Lovac i grupovođa koji su u grupi dijele samo sa svojom grupom;
-- rang iznad (lovovođa sekcije, lovovođa i lovočuvar revira, uloge udruženja) vidi sve grupe u svom opsegu.
-- Ko nije ni u jednoj grupi (vodstvo, administrator) i dalje dijeli sa cijelom sekcijom (`grupa_id` je null).
-- Grupu postavlja SERVER (okidač), klijent je ne bira. Zavisi od 001–025 i 045 (grupe). Idempotentno.

alter table public.sekcija_lokacije add column if not exists grupa_id uuid references public.grupe (id) on delete cascade;

-- Grupa u kojoj dijelim: moja grupa u toj sekciji (član ili grupovođa grupe); inače null (cijela sekcija).
create or replace function public.moja_grupa_u_sekciji(p_sek uuid, p_korisnik uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select coalesce(
    (select c.grupa_id from public.sekcija_clanovi c
      where c.sekcija_id = p_sek and c.korisnik_id = p_korisnik and c.status = 'odobren' and c.grupa_id is not null),
    (select g.id from public.grupe g where g.sekcija_id = p_sek and g.grupovodja_id = p_korisnik limit 1));
$$;

-- Rang iznad grupe: lovovođa sekcije, lovovođa/lovočuvar revira, uloge udruženja (predsjednik, lovovođa, lovočuvari).
create or replace function public.vodstvo_sekcije(p_sek uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.je_odobren() and (
    exists (select 1 from public.drustvo_uloge d where d.korisnik_id = auth.uid())
    or exists (select 1 from public.sekcije s where s.id = p_sek
      and (s.grupovodja_id = auth.uid() or s.lovocuvar_id = auth.uid()
        or public.je_vodja_revira(s.revir_id) or public.je_lovocuvar_revira(s.revir_id))));
$$;

-- Ko vidi red: vlasnik; grupa (članovi i grupovođa te grupe); vodstvo sekcije. Red bez grupe = stari način (cijela sekcija).
create or replace function public.vidi_lokaciju_reda(p_sek uuid, p_grupa uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when p_grupa is null then public.vidi_lokacije_sekcije(p_sek) or public.vodstvo_sekcije(p_sek)
    else public.vodstvo_sekcije(p_sek)
      or public.moja_grupa_u_sekciji(p_sek, auth.uid()) = p_grupa
  end;
$$;

create or replace function public.postavi_grupu_lokacije()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.grupa_id := public.moja_grupa_u_sekciji(new.sekcija_id, new.korisnik_id);
  return new;
end $$;
drop trigger if exists grupa_lokacije on public.sekcija_lokacije;
create trigger grupa_lokacije before insert or update on public.sekcija_lokacije
  for each row execute function public.postavi_grupu_lokacije();

-- Promjena grupe prekida dijeljenje: stari red bi inače ostao vidljiv staroj grupi.
create or replace function public.ocisti_lokaciju_pri_promjeni_grupe()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.grupa_id is distinct from old.grupa_id then
    delete from public.sekcija_lokacije where sekcija_id = new.sekcija_id and korisnik_id = new.korisnik_id;
  end if;
  return null;
end $$;
drop trigger if exists lokacija_grupa_promjena on public.sekcija_clanovi;
create trigger lokacija_grupa_promjena after update of grupa_id on public.sekcija_clanovi
  for each row execute function public.ocisti_lokaciju_pri_promjeni_grupe();

drop policy if exists citanje on public.sekcija_lokacije;
create policy citanje on public.sekcija_lokacije for select to authenticated
  using (do_ > now() and (korisnik_id = auth.uid() or public.vidi_lokaciju_reda(sekcija_id, grupa_id)));

revoke execute on function public.moja_grupa_u_sekciji(uuid, uuid), public.vodstvo_sekcije(uuid), public.vidi_lokaciju_reda(uuid, uuid) from public, anon;
grant execute on function public.moja_grupa_u_sekciji(uuid, uuid), public.vodstvo_sekcije(uuid), public.vidi_lokaciju_reda(uuid, uuid) to authenticated;

-- ===== 054_javni_reviri.sql =====
-- 054: spisak za registraciju uključuje i revire koji još nemaju nijednu aktivnu sekciju (npr. Jezerski), da se vide
-- pri registraciji. Red takvog revira ima sekcija_id = null. Zavisi samo od 001–025. Idempotentno.
create or replace function public.javne_sekcije()
returns table (sekcija_id uuid, naziv text, revir_id uuid, revir text)
language sql stable security definer
set search_path = public
as $$
  select s.id, s.naziv, r.id, r.naziv
    from public.reviri r left join public.sekcije s on s.revir_id = r.id and s.aktivno
   where r.aktivno
   order by r.naziv, s.naziv;
$$;
revoke execute on function public.javne_sekcije() from public;
grant execute on function public.javne_sekcije() to anon, authenticated;

-- ===== 055_vodstvo_vidi_lovove_grupovodja_zahtjev.sql =====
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
