-- Test 055: vodstvo vidi svaki lov, običan lovac ne; novi grupovođa traži ulogu, vodstvo odobrava (nalog + sekcija + grupa).
begin;
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000055a1', 'lvs55@t', '{"ime":"Vođa","prezime":"Sekcije"}'),
  ('00000000-0000-0000-0000-0000000055a2', 'lvs55b@t', '{"ime":"Vođa","prezime":"Druge"}'),
  ('00000000-0000-0000-0000-0000000055b1', 'gv55@t', '{"ime":"Novi","prezime":"Grupovođa","probni":"true"}'),
  ('00000000-0000-0000-0000-0000000055c1', 'l55@t', '{"ime":"Lovac","prezime":"Običan"}'),
  ('00000000-0000-0000-0000-0000000055c2', 'l55b@t', '{"ime":"Lovac","prezime":"Drugi"}');
update public.korisnici set odobren = true where id::text in ('00000000-0000-0000-0000-0000000055a1','00000000-0000-0000-0000-0000000055a2','00000000-0000-0000-0000-0000000055c1','00000000-0000-0000-0000-0000000055c2');
insert into public.sekcije (id, revir_id, naziv, grupovodja_id) values
  ('55000000-0000-4000-8000-0000000000a1', (select id from public.reviri where naziv = 'Krupa'), 'S55a', '00000000-0000-0000-0000-0000000055a1'),
  ('55000000-0000-4000-8000-0000000000a2', (select id from public.reviri where naziv = 'Otoka'), 'S55b', '00000000-0000-0000-0000-0000000055a2');
insert into public.sekcija_clanovi (sekcija_id, korisnik_id, status) values
  ('55000000-0000-4000-8000-0000000000a1', '00000000-0000-0000-0000-0000000055c1', 'odobren'),
  ('55000000-0000-4000-8000-0000000000a2', '00000000-0000-0000-0000-0000000055c2', 'odobren'),
  ('55000000-0000-4000-8000-0000000000a1', '00000000-0000-0000-0000-0000000055b1', 'ceka'); -- registracija već napravila zahtjev (put on conflict)
insert into public.lovovi (id, naziv, revir_id, sekcija_id, status, organizator_id, datum) values
  ('55000000-0000-4000-8000-0000000000b1', 'Lov55', (select id from public.reviri where naziv = 'Krupa'), '55000000-0000-4000-8000-0000000000a1', 'u_toku', '00000000-0000-0000-0000-0000000055a1', current_date);

set local role authenticated;
-- lovovođa DRUGE sekcije (drugi revir) vidi lov; običan lovac druge sekcije ne
do $$ begin perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000055a2', true); end $$;
do $$ begin assert (select count(*) from public.lovovi where id = '55000000-0000-4000-8000-0000000000b1') = 1, 'vodstvo vidi svaki lov u toku'; end $$;
do $$ begin perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000055c2', true); end $$;
do $$ begin assert (select count(*) from public.lovovi where id = '55000000-0000-4000-8000-0000000000b1') = 0, 'običan lovac ne vidi tuđi lov'; end $$;

-- novi grupovođa (probni nalog) traži ulogu; samo za sebe
do $$ begin perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000055b1', true); end $$;
insert into public.zahtjevi_grupovodje (sekcija_id) values ('55000000-0000-4000-8000-0000000000a1');
do $$ begin
  begin insert into public.zahtjevi_grupovodje (korisnik_id, sekcija_id) values ('00000000-0000-0000-0000-0000000055c1', '55000000-0000-4000-8000-0000000000a1'); raise exception 'FAIL: zahtjev za drugog';
  exception when insufficient_privilege then null; end;
  begin perform public.odobri_grupovodju('00000000-0000-0000-0000-0000000055b1'); raise exception 'FAIL: sam sebe';
  exception when insufficient_privilege then null; end;
end $$;
-- običan lovac ne vidi i ne odobrava
do $$ begin perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000055c1', true); end $$;
do $$ begin
  assert (select count(*) from public.zahtjevi_grupovodje) = 0, 'običan lovac ne vidi zahtjev';
  begin perform public.odobri_grupovodju('00000000-0000-0000-0000-0000000055b1'); raise exception 'FAIL: lovac odobrava';
  exception when insufficient_privilege then null; end;
end $$;
-- lovovođa druge sekcije ne odobrava (nije njegova)
do $$ begin perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000055a2', true); end $$;
do $$ begin
  begin perform public.odobri_grupovodju('00000000-0000-0000-0000-0000000055b1'); raise exception 'FAIL: tuđa sekcija';
  exception when insufficient_privilege then null; end;
end $$;
-- lovovođa te sekcije odobrava
do $$ begin perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000055a1', true); end $$;
do $$ begin
  assert (select count(*) from public.zahtjevi_grupovodje) = 1, 'lovovođa sekcije vidi zahtjev';
  perform public.odobri_grupovodju('00000000-0000-0000-0000-0000000055b1');
end $$;
reset role;
do $$ begin
  assert (select odobren from public.korisnici where id = '00000000-0000-0000-0000-0000000055b1'), 'nalog odobren';
  assert exists (select 1 from public.grupe where sekcija_id = '55000000-0000-4000-8000-0000000000a1' and grupovodja_id = '00000000-0000-0000-0000-0000000055b1'), 'grupa napravljena';
  assert (select grupa_id is not null and status = 'odobren' from public.sekcija_clanovi where sekcija_id = '55000000-0000-4000-8000-0000000000a1' and korisnik_id = '00000000-0000-0000-0000-0000000055b1'), 'u sekciji i grupi';
  assert not exists (select 1 from public.zahtjevi_grupovodje), 'zahtjev obrisan';
end $$;
rollback;
