-- Test 058: granica snijega — nema zadane vrijednosti, čitaju odobreni, mijenja samo admin, nema brisanja.
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000058a1', 'a@t', '{"ime":"Ado","prezime":"Admin"}'),
  ('00000000-0000-0000-0000-0000000058b2', 'l@t', '{"ime":"Lovro","prezime":"Lovac"}'),
  ('00000000-0000-0000-0000-0000000058c3', 'n@t', '{"ime":"Novo","prezime":"Lice"}');
update public.korisnici set odobren = true, is_admin = true where id = '00000000-0000-0000-0000-0000000058a1';
update public.korisnici set odobren = true where id = '00000000-0000-0000-0000-0000000058b2';

do $$ begin
  assert (select count(*) from public.snijeg_granica) = 0, 'granica snijega se NE puni iz migracije';
end $$;

set local role authenticated;
do $$ begin perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000058a1', true); end $$;
do $$ begin
  insert into public.snijeg_granica (visina_cm, izvor, promijenio) values (25, 'test', '00000000-0000-0000-0000-0000000058b2');
  assert (select promijenio = auth.uid() from public.snijeg_granica where izvor = 'test'), 'promijenio upisuje server';
  begin
    insert into public.snijeg_granica (visina_cm) values (0);
    raise exception 'FAIL: visina 0 prihvaćena';
  exception when check_violation then null;
  end;
  begin
    delete from public.snijeg_granica;
    raise exception 'FAIL: brisanje prošlo';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

set local role authenticated;
do $$ begin perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000058b2', true); end $$;
do $$ begin
  assert (select count(*) from public.snijeg_granica) = 1, 'lovac čita granicu';
  begin
    insert into public.snijeg_granica (visina_cm) values (10);
    raise exception 'FAIL: lovac unio granicu';
  exception when insufficient_privilege then null;
  end;
  update public.snijeg_granica set visina_cm = 99;
  assert (select visina_cm from public.snijeg_granica) = 25, 'lovac ne mijenja granicu';
end $$;
reset role;

set local role authenticated;
do $$ begin perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000058c3', true); end $$;
do $$ begin
  assert (select count(*) from public.snijeg_granica) = 0, 'neodobren ne čita';
end $$;
reset role;

rollback;
