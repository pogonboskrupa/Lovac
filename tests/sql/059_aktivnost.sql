-- Test 059: aktivnost — vlasnik upisuje svoje, vrijeme postavlja server, čita vlasnik i admin, drugi lovac ne.
begin;
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000059a1', 'a@t', '{"ime":"Ado","prezime":"Admin"}'),
  ('00000000-0000-0000-0000-0000000059b2', 'l@t', '{"ime":"Lovro","prezime":"Lovac"}'),
  ('00000000-0000-0000-0000-0000000059c3', 'm@t', '{"ime":"Mate","prezime":"Drugi"}'),
  ('00000000-0000-0000-0000-0000000059d4', 'p@t', '{"ime":"Pero","prezime":"Predsjednik"}'),
  ('00000000-0000-0000-0000-0000000059e5', 'k@t', '{"ime":"Kata","prezime":"Lovocuvar"}');
update public.korisnici set odobren = true where id in ('00000000-0000-0000-0000-0000000059d4', '00000000-0000-0000-0000-0000000059e5');
insert into public.drustvo_uloge (korisnik_id, uloga) values
  ('00000000-0000-0000-0000-0000000059d4', 'predsjednik'),
  ('00000000-0000-0000-0000-0000000059e5', 'lovocuvar');
update public.korisnici set odobren = true, is_admin = true where id = '00000000-0000-0000-0000-0000000059a1';
update public.korisnici set odobren = true where id in ('00000000-0000-0000-0000-0000000059b2', '00000000-0000-0000-0000-0000000059c3');

set local role authenticated;
do $$ begin perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000059b2', true); end $$;
do $$ begin
  insert into public.aktivnost (korisnik_id, verzija, zadnje_online) values ('00000000-0000-0000-0000-0000000059b2', 'v2.1.4', '2000-01-01');
  assert (select zadnje_online > now() - interval '1 minute' from public.aktivnost), 'vrijeme postavlja server, ne klijent';
  insert into public.aktivnost (korisnik_id, verzija) values ('00000000-0000-0000-0000-0000000059b2', 'v2.1.5')
    on conflict (korisnik_id) do update set verzija = excluded.verzija;
  assert (select verzija from public.aktivnost) = 'v2.1.5', 'upsert osvježava';
  begin
    insert into public.aktivnost (korisnik_id, verzija) values ('00000000-0000-0000-0000-0000000059c3', 'x');
    raise exception 'FAIL: upis za drugog';
  exception when others then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
  begin
    delete from public.aktivnost;
    raise exception 'FAIL: brisanje prošlo';
  exception when insufficient_privilege then null;
  end;
end $$;

do $$ begin perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000059c3', true); end $$;
do $$ begin assert (select count(*) from public.aktivnost) = 0, 'drugi lovac ne vidi tuđu aktivnost'; end $$;

do $$ begin perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000059a1', true); end $$;
do $$ begin assert (select count(*) from public.aktivnost) = 0, 'admin bez oznake (060) ne vidi tuđu aktivnost'; end $$;
do $$ begin perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000059d4', true); end $$;
do $$ begin assert (select count(*) from public.aktivnost) = 0, 'predsjednik bez oznake ne vidi tuđu aktivnost'; end $$;

do $$ begin perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000059e5', true); end $$;
do $$ begin assert (select count(*) from public.aktivnost) = 0, 'lovočuvar NE vidi aktivnost'; end $$;
reset role;
rollback;
