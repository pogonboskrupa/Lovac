-- Test 060: tuđu aktivnost vidi samo označen korisnik; admin bez oznake, predsjednik i lovac ne; oznaku postavlja samo admin.
begin;
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000060a1', 'a@t', '{"ime":"Ado","prezime":"Admin"}'),
  ('00000000-0000-0000-0000-0000000060b2', 'l@t', '{"ime":"Lovro","prezime":"Lovac"}'),
  ('00000000-0000-0000-0000-0000000060c3', 'n@t', '{"ime":"Nedim","prezime":"Oznacen"}');
update public.korisnici set odobren = true where id in ('00000000-0000-0000-0000-0000000060b2', '00000000-0000-0000-0000-0000000060c3');
update public.korisnici set odobren = true, is_admin = true where id = '00000000-0000-0000-0000-0000000060a1';
insert into public.aktivnost (korisnik_id, verzija) values ('00000000-0000-0000-0000-0000000060b2', 'v2.1.8');

set local role authenticated;
do $$ begin perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000060b2', true); end $$;
do $$ begin
  begin
    insert into public.aktivnost_pregled (korisnik_id) values ('00000000-0000-0000-0000-0000000060b2');
    raise exception 'FAIL: lovac sam sebi dao pregled';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if;
  end;
  assert (select count(*) from public.aktivnost) = 1, 'vlasnik vidi svoju';
end $$;

do $$ begin perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000060a1', true); end $$;
do $$ begin
  assert (select count(*) from public.aktivnost) = 0, 'admin BEZ oznake ne vidi tuđu aktivnost';
  insert into public.aktivnost_pregled (korisnik_id, postavio) values ('00000000-0000-0000-0000-0000000060c3', '00000000-0000-0000-0000-0000000060a1');
  assert (select count(*) from public.aktivnost_pregled) = 1, 'admin vidi oznake';
end $$;

do $$ begin perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000060c3', true); end $$;
do $$ begin
  assert (select count(*) from public.aktivnost) = 1, 'označen vidi tuđu aktivnost';
  assert (select count(*) from public.aktivnost_pregled) = 1, 'označen vidi svoju oznaku';
end $$;

do $$ begin perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000060a1', true); end $$;
do $$ begin
  delete from public.aktivnost_pregled where korisnik_id = '00000000-0000-0000-0000-0000000060c3';
  assert (select count(*) from public.aktivnost_pregled) = 0, 'admin skida oznaku';
end $$;
reset role;
rollback;
