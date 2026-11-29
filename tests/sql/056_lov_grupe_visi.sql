-- Test 056: lov grupe prave grupovođa (svoju), lovovođa sekcije (grupe svoje sekcije), lovovođa revira (cijeli revir),
-- predsjednik i admin (sve) — bez dopuštenja grupovođe; lovac i lovovođa TUĐE sekcije ne mogu.
begin;
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000056a1', 'adm56@t', '{"ime":"Ado","prezime":"Admin"}'),
  ('00000000-0000-0000-0000-0000000056a2', 'pred56@t', '{"ime":"Pero","prezime":"Predsjednik"}'),
  ('00000000-0000-0000-0000-0000000056a3', 'lvs56@t', '{"ime":"Sead","prezime":"LovovodaSekcije"}'),
  ('00000000-0000-0000-0000-0000000056a4', 'lvr56@t', '{"ime":"Rade","prezime":"LovovodaRevira"}'),
  ('00000000-0000-0000-0000-0000000056a5', 'gv56@t', '{"ime":"Goran","prezime":"Grupovodja"}'),
  ('00000000-0000-0000-0000-0000000056a6', 'lov56@t', '{"ime":"Luka","prezime":"Lovac"}'),
  ('00000000-0000-0000-0000-0000000056a7', 'tudji56@t', '{"ime":"Tuđi","prezime":"Lovovodja"}');
update public.korisnici set odobren = true where id::text like '00000000-0000-0000-0000-0000000056a%';
update public.korisnici set is_admin = true where id = '00000000-0000-0000-0000-0000000056a1';

do $$
declare krupa uuid; otoka uuid; s1 uuid := '55555555-0000-4000-8000-000000000561'; s2 uuid := '55555555-0000-4000-8000-000000000562'; g uuid := '77777777-0000-4000-8000-000000000561';
begin
  select id into krupa from public.reviri order by naziv limit 1;
  select id into otoka from public.reviri where id <> krupa order by naziv limit 1;
  insert into public.sekcije (id, revir_id, naziv, grupovodja_id) values (s1, krupa, 'Sekcija 56a', '00000000-0000-0000-0000-0000000056a3'), (s2, krupa, 'Sekcija 56b', '00000000-0000-0000-0000-0000000056a7');
  insert into public.sekcija_clanovi (sekcija_id, korisnik_id, status) values
    (s1, '00000000-0000-0000-0000-0000000056a5', 'odobren'), (s1, '00000000-0000-0000-0000-0000000056a6', 'odobren');
  insert into public.grupe (id, sekcija_id, grupovodja_id) values (g, s1, '00000000-0000-0000-0000-0000000056a5');
  insert into public.drustvo_uloge values ('00000000-0000-0000-0000-0000000056a2', 'predsjednik');
  insert into public.revir_vodje (revir_id, korisnik_id) values (krupa, '00000000-0000-0000-0000-0000000056a4');

  -- ko smije praviti lov te grupe (bez dopuštenja grupovođe)
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000056a5', true); set local role authenticated;
  assert public.moze_praviti_lov(krupa, s1, g), 'grupovođa pravi lov svoje grupe';
  reset role;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000056a3', true); set local role authenticated;
  assert public.moze_praviti_lov(krupa, s1, g), 'lovovođa sekcije pravi lov grupe svoje sekcije bez dopuštenja';
  assert public.moze_praviti_lov(krupa, s1, null), 'lovovođa sekcije pravi lov cijele sekcije';
  reset role;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000056a4', true); set local role authenticated;
  assert public.moze_praviti_lov(krupa, s1, g) and public.moze_praviti_lov(krupa, s2, null), 'lovovođa revira: sve sekcije revira';
  reset role;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000056a2', true); set local role authenticated;
  assert public.moze_praviti_lov(krupa, s1, g), 'predsjednik pravi lov grupe';
  reset role;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000056a1', true); set local role authenticated;
  assert public.moze_praviti_lov(krupa, s1, g), 'admin pravi lov grupe';
  reset role;
  -- ne mogu: lovac, lovovođa tuđe sekcije
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000056a6', true); set local role authenticated;
  assert not public.moze_praviti_lov(krupa, s1, g), 'lovac ne pravi lov grupe';
  reset role;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000056a7', true); set local role authenticated;
  assert not public.moze_praviti_lov(krupa, s1, g), 'lovovođa tuđe sekcije ne pravi lov grupe';
  assert public.moze_praviti_lov(krupa, s2, null), 'lovovođa svoje sekcije da';
  reset role;
  -- stvarni upis lova grupe od lovovođe sekcije
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000056a3', true); set local role authenticated;
  insert into public.lovovi (revir_id, sekcija_id, grupa_id, naziv, datum, organizator_id) values (krupa, s1, g, 'Lov grupe (zamjena)', current_date, '00000000-0000-0000-0000-0000000056a3');
  reset role;
end $$;
rollback;
