# Postavljanje društva — vodič za administratora

Redoslijed koraka kad se aplikacija prvi put koristi (ili kad se dodaje novi revir, sekcija ili grupa). Pravo za svaku radnju provjerava server, pa se neke stvari vide samo administratoru ili vodstvu.

## 0. Server (jednom)
1. U Supabase → SQL Editor pokreni migracije redom 001–044, pa `docs/sql/pokreni-045-055.sql` (045–055 jednim pokretanjem; sve je idempotentno, ponovno pokretanje ne smeta).
2. Provjeri stanje javnim ključem (`docs/PROVJERA-SERVERA.md`). Besplatni projekat se pauzira poslije ~7 dana mirovanja ("Restore" u Supabase nadzornoj ploči).
3. Postavi rezervnu kopiju baze (sedmično `pg_dump`) — besplatni plan je ne daje pouzdano.

## 1. Struktura društva
Redoslijed: **društvo → revir → sekcija → grupa → lovac.** Reviri (Krupa, Otoka, Jezerski) već postoje.

| Uloga | Koliko | Gdje se postavlja |
|---|---|---|
| Predsjednik | 1 | Korisnici i odobrenja → korisnik → Upravljanje → Uloge |
| Lovočuvar društva | najviše 2 | isto |
| Lovovođa društva | 1 | isto |
| Lovovođa revira | 1 po reviru | isto |
| Lovovođa sekcije | 1 po sekciji | isto, ili pri pravljenju sekcije |
| Grupovođa | 1 po grupi | Struktura LD Grmeč, Tab sekcije → Grupe, ili samoregistracija |

Pregled stanja: Postavke → tab **Struktura LD Grmeč** (prazno mjesto je "Nije postavljen"/"Slobodno mjesto").

## 2. Sekcije
1. Meni → **Sekcije i pristup** → nova sekcija (revir, naziv, lovovođa sekcije). Sekciju mogu praviti administrator, predsjednik, lovovođa društva, lovovođa i lovočuvar revira (svoj revir).
2. Revir bez sekcije vidi se pri registraciji tek kad ima bar jednu sekciju (migracija 054).

## 3. Lovci
**Kako lovac dolazi u aplikaciju**
- **Sam se registruje** (Novi nalog): bira revir i sekciju, može označiti "grupovođa". Nalog je probni 24 sata dok ga ne prihvati lovovođa sekcije, lovočuvar revira ili administrator (Korisnici i odobrenja → "Odobri i primi u sekciju"). Zahtjev za grupovođu odobrava se tamo ("Odobri kao grupovođu").
- **Pravi ga vodstvo:** Korisnici i odobrenja → Novi lovac. Redom se bira **revir → sekcija → grupa** (postojeća, nova ili bez grupe). Nalog je odmah odobren. PIN predaj lovcu lično; neka ga promijeni u Postavke → Nalog.
- Nalozi lovočuvara i lovovođa prave se samo preko administratora (Novi lovac sa ulogom), nikad samoregistracijom.

**Isti ime i prezime:** koristi se polje "nadimak ili broj člana".

## 4. Grupe
- Grupa nema naziv, prepoznaje se po grupovođi. Lovac je u tačno jednoj grupi.
- Pravi se u tabu sekcije → Grupe ili u Struktura LD Grmeč. Grupovođa mora biti odobren član sekcije.
- Lovac koji je već u grupi ili ima ulogu ne nudi se za drugu dok se ne skine.
- Korisnik koji koristi aplikaciju, a ne treba biti u pregledima (npr. administrator): Korisnici → Upravljanje → Nalog → "Sakrij iz pregleda".

## 5. Lov
- "+" → **Dodaj lov**: lov se pravi na nivou grupe (zadano), a "cijela sekcija" je izuzetak. Grupovođa pravi lov svoje grupe; viši (lovovođa sekcije, društva, administrator) samo uz dopuštenje grupovođe, osim lovovođe revira.
- Lovci dobijaju pitanje "Dolaziš?", a od v2.0.2 i **podsjetnike**: dan prije u 18:00, ujutro u 6:30 i sat prije okupljanja. Vrijeme okupljanja se upisuje u formi lova (ide u napomenu kao "Okupljanje u HH:MM.").
- Vodstvo dobija tab **Lov** dok traje bilo koji lov i vidi lovce koji dijele lokaciju.

## 6. Propisi
Lovostaj i lovno vrijeme unosi administrator (Postavke → Administracija → Propisi i spiskovi). Propisi se nikad ne zakucavaju u kod; bez unosa aplikacija piše "Nije uneseno".

## 7. Redovno održavanje
- Provjeri "Čeka odluku" značku na Korisnici i odobrenja.
- Poslije novog izdanja: pokreni nove migracije (vidi `CLAUDE.md`, svaka verzija navodi da li je potrebna).
- Aplikacija ne zamjenjuje pravila lova, vođu lova ni službeni lovački dnevnik.
