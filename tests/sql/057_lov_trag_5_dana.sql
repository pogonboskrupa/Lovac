-- Test 057: trag kretanja snimljen bez signala se prima do 5 dana poslije kraja lova; tačke starije od 5 dana i neučesnik ne;
-- ocisti_stare_tragove() briše samo tačke starije od 5 dana.
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000057a1', 'adm57@t', '{"ime":"Ado","prezime":"Admin"}'),
  ('00000000-0000-0000-0000-0000000057c1', 'uc57@t', '{"ime":"Uroš","prezime":"Učesnik"}'),
  ('00000000-0000-0000-0000-0000000057c2', 'ne57@t', '{"ime":"Nije","prezime":"Ucesnik"}');
update public.korisnici set odobren = true where id::text like '00000000-0000-0000-0000-0000000057%';
update public.korisnici set is_admin = true where id = '00000000-0000-0000-0000-0000000057a1';

do $$
declare krupa uuid := (select id from public.reviri where naziv = 'Krupa');
begin
  insert into public.sekcije (id, revir_id, naziv) values ('55555555-0000-4000-8000-000000000571', krupa, 'Sekcija 57');
  insert into public.sekcija_clanovi (sekcija_id, korisnik_id, status) values
    ('55555555-0000-4000-8000-000000000571', '00000000-0000-0000-0000-0000000057c1', 'odobren'),
    ('55555555-0000-4000-8000-000000000571', '00000000-0000-0000-0000-0000000057c2', 'odobren');
  insert into public.lovovi (id, revir_id, naziv, datum, organizator_id, sekcija_id, status) values
    ('77777777-0000-4000-8000-000000000571', krupa, 'Lov 57 u toku', current_date, '00000000-0000-0000-0000-0000000057a1', '55555555-0000-4000-8000-000000000571', 'planiran'),
    ('77777777-0000-4000-8000-000000000572', krupa, 'Lov 57 završen jučer', current_date - 1, '00000000-0000-0000-0000-0000000057a1', '55555555-0000-4000-8000-000000000571', 'planiran'),
    ('77777777-0000-4000-8000-000000000573', krupa, 'Lov 57 završen prije 6 dana', current_date - 6, '00000000-0000-0000-0000-0000000057a1', '55555555-0000-4000-8000-000000000571', 'planiran');
  insert into public.lov_ucesnici (lov_id, korisnik_id, uloga) select l, '00000000-0000-0000-0000-0000000057c1', 'strijelac'
    from unnest(array['77777777-0000-4000-8000-000000000571', '77777777-0000-4000-8000-000000000572', '77777777-0000-4000-8000-000000000573']::uuid[]) l;
  update public.lovovi set status = 'u_toku' where id in ('77777777-0000-4000-8000-000000000571', '77777777-0000-4000-8000-000000000572', '77777777-0000-4000-8000-000000000573');
  update public.lovovi set status = 'zavrsen' where id in ('77777777-0000-4000-8000-000000000572', '77777777-0000-4000-8000-000000000573');
  update public.lovovi set kraj = now() - interval '1 day' where id = '77777777-0000-4000-8000-000000000572';
  update public.lovovi set kraj = now() - interval '6 days' where id = '77777777-0000-4000-8000-000000000573';
end $$;

do $$
declare ok boolean;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000057c1', true);
  set local role authenticated;
  -- lov u toku: radi kao prije
  insert into public.lov_tragovi (lov_id, korisnik_id, t, lat, lon) values ('77777777-0000-4000-8000-000000000571', '00000000-0000-0000-0000-0000000057c1', now(), 44.8, 16.1);
  -- lov završen jučer: tačke snimljene bez veze se primaju
  insert into public.lov_tragovi (lov_id, korisnik_id, t, lat, lon) values ('77777777-0000-4000-8000-000000000572', '00000000-0000-0000-0000-0000000057c1', now() - interval '1 day', 44.8, 16.1);
  -- lov završen prije 6 dana: ne
  ok := true;
  begin insert into public.lov_tragovi (lov_id, korisnik_id, t, lat, lon) values ('77777777-0000-4000-8000-000000000573', '00000000-0000-0000-0000-0000000057c1', now() - interval '6 days', 44.8, 16.1); ok := false;
  exception when insufficient_privilege then null; end;
  assert ok, 'lov završen prije 6 dana ne prima tačke';
  -- tačka starija od 5 dana ni u lovu u toku
  begin insert into public.lov_tragovi (lov_id, korisnik_id, t, lat, lon) values ('77777777-0000-4000-8000-000000000571', '00000000-0000-0000-0000-0000000057c1', now() - interval '6 days', 44.8, 16.1); ok := false;
  exception when insufficient_privilege then null; end;
  assert ok, 'tačka starija od 5 dana se ne prima';
  -- neučesnik ne šalje
  reset role;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000057c2', true);
  set local role authenticated;
  begin insert into public.lov_tragovi (lov_id, korisnik_id, t, lat, lon) values ('77777777-0000-4000-8000-000000000572', '00000000-0000-0000-0000-0000000057c2', now(), 44.8, 16.1); ok := false;
  exception when insufficient_privilege then null; end;
  assert ok, 'neučesnik ne šalje trag';
  reset role;
end $$;

-- čišćenje: postavi dvije stare tačke direktno (postojeće redove), pa očisti
insert into public.lov_tragovi (lov_id, korisnik_id, t, lat, lon) values
  ('77777777-0000-4000-8000-000000000572', '00000000-0000-0000-0000-0000000057c1', now() - interval '7 days', 44.8, 16.1),
  ('77777777-0000-4000-8000-000000000572', '00000000-0000-0000-0000-0000000057c1', now() - interval '6 days 1 hour', 44.8, 16.1);
do $$
declare n integer; ostalo integer;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000057c1', true);
  set local role authenticated;
  n := public.ocisti_stare_tragove();
  reset role;
  assert n = 2, format('obrisano %s starih tačaka (treba 2)', n);
  select count(*) into ostalo from public.lov_tragovi where lov_id::text like '77777777-0000-4000-8000-00000000057%';
  assert ostalo = 2, format('ostale %s tačke (treba 2: lov u toku i jučerašnji)', ostalo);
end $$;
rollback;
