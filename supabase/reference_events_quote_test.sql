-- ============================================================
-- reference_events_quote_test.sql
--
-- Status: NOCH NICHT AUSGEFUEHRT. Fuer den Supabase SQL Editor von
-- PRODUKTION (Projekt-Ref bfyucjjyarvqeftqqihm), NACH der Migration
-- supabase/reference_events_quote.sql, in einem eigenen Lauf (nicht
-- zusammen mit der Migration).
--
-- VOR dem Lauf: In Zeile "v_slug constant text := ..." den Slug einer
-- vorhandenen Band eintragen. Fehlt der Slug (Platzhalter unveraendert,
-- leer) oder gibt es nicht genau EINE Band mit diesem Slug, bricht der Test
-- ab, bevor irgendetwas geschrieben wird.
--
-- Ablauf: BEGIN ... ROLLBACK. Der Test enthaelt kein COMMIT. Alles, was er
-- anlegt oder aendert (zwei temporaere Referenzen mit dem Namenspraefix
-- ZZ_TEST_REFERENZZITAT_), verschwindet mit dem ROLLBACK am Ende. Die
-- Testreferenzen werden nur ueber ihre von den RPCs zurueckgegebenen IDs
-- bearbeitet; bestehende Referenzen werden nie angefasst.
--
-- WAS GEPRUEFT WIRD (alles mit den benannten Argumenten, die der alte und
-- der neue App-Code senden):
--   0. Alle vier Fassungen vorhanden (create 7/10, update 8/11) und die drei
--      Spalten da -- sonst Abbruch vor dem ersten Schreiben.
--   1. Alter create (7 Argumente, p_description + p_kind): legt an, die
--      Zitatspalten bleiben NULL.
--   2. Neuer create (10 Argumente) mit Zitat, Name, Funktion: Werte werden
--      gespeichert (Aussenleerraum entfernt, Zeilenumbruch im Zitat
--      erhalten, CRLF -> LF).
--   3. Lesepfad (SELECT * auf reference_events): alle drei Werte lesbar.
--   4. Alter update (8 Argumente, aendert Ort/Zusatz): die drei Zitatwerte
--      bleiben erhalten.
--   5. Neuer update (11 Argumente): mit unveraenderten Zitatwerten bleibt das
--      Zitat; mit leeren Werten ('' / nur Leerraum / NULL) stehen danach alle
--      drei Spalten auf NULL. Grenzwerte 800/200/200 Zeichen sind erlaubt.
--   6. Fehlerfaelle: unvollstaendiges Zitat (nur Zitat, nur Name, nur
--      Funktion; auch beim create) -> SQLSTATE RE008; Ueberlaenge
--      (Zitat 801, Name 201, Funktion 201; auch beim create) -> RE009.
--      Nach jedem abgewiesenen Aufruf ist die Testzeile unveraendert (JSON-
--      Vergleich der ganzen Zeile inkl. updated_at) bzw. beim create ist die
--      Zeilenzahl der Band unveraendert.
-- Jede Abweichung loest RAISE EXCEPTION "TEST FEHLGESCHLAGEN: ..." aus; der
-- Lauf bricht dann mit einem SQL-Fehler ab. Bestandene Pruefungen erscheinen
-- als RAISE NOTICE und als Ergebnistabelle (SELECT vor dem ROLLBACK).
-- Ob der SQL Editor die Ergebnistabelle oder nur "Success" anzeigt, haengt
-- vom Editor ab: Endet der Lauf ohne Fehlermeldung, sind alle Pruefungen
-- bestanden, denn jede Abweichung bricht mit Fehler ab.
--
-- GRENZE DES TESTS: Er prueft SQL-Aufloesung der Ueberladungen (benannte
-- Argumente wie bei PostgREST) und die Datenbanklogik. Einen HTTP-Aufruf ueber
-- PostgREST/supabase-js prueft er NICHT (kein Schema-Cache, keine JSON-
-- Typumwandlung, keine Rollenwechsel auf service_role). Er laeuft im SQL
-- Editor typischerweise als Rolle postgres; die EXECUTE-Rechte von
-- service_role/anon/authenticated zeigt reference_events_quote_vorher.sql.
--
-- NEBENWIRKUNGEN (soweit aus den Funktionsdefinitionen und dem Schema im Repo
-- ersichtlich; Produktion lokal nicht verifizierbar):
--   - Keine Sequenzen: id = gen_random_uuid(), sort_order = max(sort_order)+1.
--   - Trigger trg_reference_events_updated_at (BEFORE UPDATE, set_updated_at)
--     feuert bei den Updates; die Aenderung wird mit zurueckgerollt.
--   - Die RPCs sperren kurz die Zeile der gewaehlten Band (SELECT ... FOR
--     UPDATE) bis zum ROLLBACK -- parallele Admin-Speicherungen dieser Band
--     warten waehrenddessen. Laufzeit daher kurz halten, Band mit wenig
--     Betrieb waehlen.
--   - Das ROLLBACK macht NICHT rueckgaengig: verbrauchte Transaktions-IDs,
--     geschriebenes WAL, Zaehler in pg_stat_* und tote Tupel (spaeter von
--     Autovacuum bereinigt); ebenso Logging/Audit-Erweiterungen
--     (z. B. pgaudit), falls aktiv.
--   - Nicht aus dem Repo erkennbar (nur in der echten DB pruefbar, siehe
--     Abschnitt "trigger" in reference_events_quote_vorher.sql): weitere
--     Trigger auf reference_events oder bands, Publikationen/Realtime,
--     Webhooks. Datenbank-interne Effekte in der Transaktion werden
--     zurueckgerollt; Aktionen ausserhalb der Transaktion (z. B. ein sofort
--     gesendeter HTTP-Aufruf einer Erweiterung) nicht.
--
-- NACH EINEM FEHLER: Bleibt die Transaktion offen/abgebrochen (typisch im SQL
-- Editor: Meldung "current transaction is aborted" bei jedem weiteren
-- Befehl), einmalig ausfuehren:
--     rollback;
-- (ohne offene Transaktion ist das harmlos, es gibt nur eine Warnung).
-- Danach kontrollieren, dass nichts zurueckgeblieben ist:
--     select count(*) from public.reference_events
--      where event_name like 'ZZ_TEST_REFERENZZITAT_%';   -- erwartet 0
-- ============================================================

begin;

create temp table quote_test_report (
  checked_at timestamptz not null default clock_timestamp(),
  check_name text not null,
  result     text not null
) on commit drop;

create function pg_temp.qt_assert(p_ok boolean, p_name text, p_detail text default null)
returns void
language plpgsql
as $f$
begin
  if p_ok is not true then
    raise exception 'TEST FEHLGESCHLAGEN: % (%)', p_name, coalesce(p_detail, 'ohne Detail');
  end if;
  insert into pg_temp.quote_test_report (check_name, result) values (p_name, 'bestanden');
  raise notice 'bestanden: %', p_name;
end
$f$;

do $test$
declare
  -- >>> HIER den Slug einer vorhandenen Band eintragen <<<
  v_slug constant text := 'HIER_BAND_SLUG_EINTRAGEN';

  v_band_count   integer;
  v_band_id      uuid;
  v_marker       text := 'ZZ_TEST_REFERENZZITAT_' || replace(gen_random_uuid()::text, '-', '');
  v_rows_before  integer;
  v_rows_now     integer;
  v_id_old       uuid;
  v_id_new       uuid;
  r              public.reference_events;
  r_old          public.reference_events;
  v_snapshot     jsonb;
  v_failed       boolean;
  v_sort_old     integer;
begin
  -- ---------------------------------------------------------
  -- 0. Vorbedingungen -- ALLES vor dem ersten Schreiben
  -- ---------------------------------------------------------
  if v_slug is null or btrim(v_slug) = '' or v_slug = 'HIER_BAND_SLUG_EINTRAGEN' then
    raise exception 'ABBRUCH vor dem ersten Schreiben: Band-Slug nicht eingetragen (Platzhalter v_slug ersetzen).';
  end if;

  select count(*) into v_band_count from public.bands where slug = v_slug;
  if v_band_count <> 1 then
    raise exception 'ABBRUCH vor dem ersten Schreiben: % Baender mit slug = % gefunden, erwartet genau 1.', v_band_count, v_slug;
  end if;
  select id into v_band_id from public.bands where slug = v_slug;

  perform pg_temp.qt_assert(
    (select count(*) from information_schema.columns
       where table_schema = 'public' and table_name = 'reference_events'
         and column_name in ('quote_text', 'quote_author', 'quote_role')) = 3,
    '0a Spalten quote_text, quote_author, quote_role vorhanden');
  perform pg_temp.qt_assert(
    to_regprocedure('public.fn_reference_event_create(uuid, text, text, text, integer, text, text)') is not null,
    '0b alte create-Fassung (7 Argumente) vorhanden');
  perform pg_temp.qt_assert(
    to_regprocedure('public.fn_reference_event_create(uuid, text, text, text, integer, text, text, text, text, text)') is not null,
    '0c neue create-Fassung (10 Argumente) vorhanden');
  perform pg_temp.qt_assert(
    to_regprocedure('public.fn_reference_event_update(uuid, uuid, text, text, text, integer, text, text)') is not null,
    '0d alte update-Fassung (8 Argumente) vorhanden');
  perform pg_temp.qt_assert(
    to_regprocedure('public.fn_reference_event_update(uuid, uuid, text, text, text, integer, text, text, text, text, text)') is not null,
    '0e neue update-Fassung (11 Argumente) vorhanden');

  select count(*) into v_rows_before from public.reference_events where band_id = v_band_id;

  -- ---------------------------------------------------------
  -- 1. Alter create (7 Argumente) -- Argumentnamen des bisherigen App-Codes
  -- ---------------------------------------------------------
  r_old := public.fn_reference_event_create(
    p_band_id       => v_band_id,
    p_event_name    => v_marker || '_ALT',
    p_location_name => null::text,
    p_city          => null::text,
    p_year          => null::integer,
    p_description   => null::text,
    p_kind          => 'sonstiges'
  );
  v_id_old  := r_old.id;
  v_sort_old := r_old.sort_order;
  perform pg_temp.qt_assert(v_id_old is not null and r_old.event_name = v_marker || '_ALT',
    '1a alter create legt die Referenz an');
  perform pg_temp.qt_assert(
    r_old.quote_text is null and r_old.quote_author is null and r_old.quote_role is null,
    '1b alter create laesst alle drei Zitatspalten NULL');

  -- ---------------------------------------------------------
  -- 2. Neuer create (10 Argumente) mit Zitat, Name, Funktion
  -- ---------------------------------------------------------
  r := public.fn_reference_event_create(
    p_band_id       => v_band_id,
    p_event_name    => v_marker || '_NEU',
    p_location_name => 'Testlocation',
    p_city          => 'Testort',
    p_year          => 2024,
    p_description   => 'Testzusatz',
    p_kind          => 'hochzeit',
    p_quote_text    => E'  Erste Zeile\r\nZweite Zeile  ',
    p_quote_author  => '  Test   Person ',
    p_quote_role    => ' Testfunktion '
  );
  v_id_new := r.id;
  perform pg_temp.qt_assert(v_id_new is not null and v_id_new <> v_id_old, '2a neuer create legt eine zweite Referenz an');
  perform pg_temp.qt_assert(r.quote_text = E'Erste Zeile\nZweite Zeile',
    '2b Zitat: Aussenleerraum entfernt, Zeilenumbruch erhalten (CRLF -> LF)', r.quote_text);
  perform pg_temp.qt_assert(r.quote_author = 'Test Person', '2c Name normalisiert', r.quote_author);
  perform pg_temp.qt_assert(r.quote_role = 'Testfunktion', '2d Funktion normalisiert', r.quote_role);
  perform pg_temp.qt_assert(r.kind = 'hochzeit' and r.description = 'Testzusatz' and r.year = 2024
    and r.location_name = 'Testlocation' and r.city = 'Testort',
    '2e uebrige Felder (Art, Zusatz, Jahr, Location, Ort) unveraendert gespeichert');
  perform pg_temp.qt_assert(r.sort_order > v_sort_old, '2f sort_order wird fortgezaehlt');

  -- ---------------------------------------------------------
  -- 3. Lesepfad: SELECT * auf reference_events (wie die App ueber reference_events (*))
  -- ---------------------------------------------------------
  select * into r from public.reference_events where id = v_id_new;
  perform pg_temp.qt_assert(
    r.quote_text = E'Erste Zeile\nZweite Zeile' and r.quote_author = 'Test Person' and r.quote_role = 'Testfunktion',
    '3 Lesepfad liefert alle drei gespeicherten Zitatwerte');

  -- ---------------------------------------------------------
  -- 4. Alter update (8 Argumente) -- aendert andere Felder, Zitat bleibt
  -- ---------------------------------------------------------
  r := public.fn_reference_event_update(
    p_id            => v_id_new,
    p_band_id       => v_band_id,
    p_event_name    => v_marker || '_NEU',
    p_location_name => 'Testlocation',
    p_city          => 'Testort2',
    p_year          => 2024,
    p_description   => 'Testzusatz geaendert',
    p_kind          => 'hochzeit'
  );
  perform pg_temp.qt_assert(r.city = 'Testort2' and r.description = 'Testzusatz geaendert',
    '4a alter update aendert Ort und Zusatz');
  perform pg_temp.qt_assert(
    r.quote_text = E'Erste Zeile\nZweite Zeile' and r.quote_author = 'Test Person' and r.quote_role = 'Testfunktion',
    '4b alter update erhaelt alle drei Zitatwerte');
  select * into r from public.reference_events where id = v_id_new;
  perform pg_temp.qt_assert(
    r.quote_text = E'Erste Zeile\nZweite Zeile' and r.quote_author = 'Test Person' and r.quote_role = 'Testfunktion',
    '4c Zitatwerte nach dem alten update auch beim erneuten Lesen vorhanden');

  -- ---------------------------------------------------------
  -- 5. Neuer update (11 Argumente)
  -- ---------------------------------------------------------
  -- 5a: Formularverhalten -- anderes Feld aendern, Zitatwerte unveraendert mitsenden
  r := public.fn_reference_event_update(
    p_id            => v_id_new,
    p_band_id       => v_band_id,
    p_event_name    => v_marker || '_NEU',
    p_location_name => 'Testlocation',
    p_city          => 'Testort3',
    p_year          => 2024,
    p_description   => 'Testzusatz geaendert',
    p_kind          => 'hochzeit',
    p_quote_text    => r.quote_text,
    p_quote_author  => r.quote_author,
    p_quote_role    => r.quote_role
  );
  perform pg_temp.qt_assert(r.city = 'Testort3'
    and r.quote_text = E'Erste Zeile\nZweite Zeile' and r.quote_author = 'Test Person' and r.quote_role = 'Testfunktion',
    '5a neuer update mit unveraenderten Zitatwerten erhaelt das Zitat');

  -- 5b: bewusstes Entfernen mit leeren Werten ('' / nur Leerraum / NULL)
  r := public.fn_reference_event_update(
    p_id            => v_id_new,
    p_band_id       => v_band_id,
    p_event_name    => v_marker || '_NEU',
    p_location_name => 'Testlocation',
    p_city          => 'Testort3',
    p_year          => 2024,
    p_description   => 'Testzusatz geaendert',
    p_kind          => 'hochzeit',
    p_quote_text    => '',
    p_quote_author  => E'  \n ',
    p_quote_role    => null::text
  );
  perform pg_temp.qt_assert(r.quote_text is null and r.quote_author is null and r.quote_role is null,
    '5b neuer update mit leeren Werten setzt alle drei Zitatspalten auf NULL');
  select * into r from public.reference_events where id = v_id_new;
  perform pg_temp.qt_assert(r.quote_text is null and r.quote_author is null and r.quote_role is null
    and r.city = 'Testort3' and r.description = 'Testzusatz geaendert',
    '5c nach dem Entfernen beim Lesen alle drei NULL, andere Felder unveraendert');

  -- 5d: Grenzwerte 800 / 200 / 200 Zeichen sind erlaubt
  r := public.fn_reference_event_update(
    p_id            => v_id_new,
    p_band_id       => v_band_id,
    p_event_name    => v_marker || '_NEU',
    p_location_name => 'Testlocation',
    p_city          => 'Testort3',
    p_year          => 2024,
    p_description   => 'Testzusatz geaendert',
    p_kind          => 'hochzeit',
    p_quote_text    => repeat('a', 800),
    p_quote_author  => repeat('b', 200),
    p_quote_role    => repeat('c', 200)
  );
  perform pg_temp.qt_assert(
    char_length(r.quote_text) = 800 and char_length(r.quote_author) = 200 and char_length(r.quote_role) = 200,
    '5d Grenzwerte 800/200/200 Zeichen werden gespeichert');

  -- 5e: Entfernen mit ausschliesslich NULL-Werten
  r := public.fn_reference_event_update(
    p_id            => v_id_new,
    p_band_id       => v_band_id,
    p_event_name    => v_marker || '_NEU',
    p_location_name => 'Testlocation',
    p_city          => 'Testort3',
    p_year          => 2024,
    p_description   => 'Testzusatz geaendert',
    p_kind          => 'hochzeit',
    p_quote_text    => null::text,
    p_quote_author  => null::text,
    p_quote_role    => null::text
  );
  perform pg_temp.qt_assert(r.quote_text is null and r.quote_author is null and r.quote_role is null,
    '5e neuer update mit NULL-Werten entfernt das Zitat');

  -- Ausgangszustand fuer die Fehlerfaelle: vollstaendiges Zitat setzen und Zeile sichern
  r := public.fn_reference_event_update(
    p_id            => v_id_new,
    p_band_id       => v_band_id,
    p_event_name    => v_marker || '_NEU',
    p_location_name => 'Testlocation',
    p_city          => 'Testort3',
    p_year          => 2024,
    p_description   => 'Testzusatz geaendert',
    p_kind          => 'hochzeit',
    p_quote_text    => 'Ausgangszitat',
    p_quote_author  => 'Ausgangsname',
    p_quote_role    => 'Ausgangsfunktion'
  );
  select to_jsonb(x) into v_snapshot from public.reference_events x where x.id = v_id_new;
  select count(*) into v_rows_now from public.reference_events where band_id = v_band_id;

  -- ---------------------------------------------------------
  -- 6. Fehlerfaelle: RE008 (unvollstaendig) und RE009 (zu lang)
  --    Erwartet wird jeweils genau dieser SQLSTATE; jeder andere Fehler
  --    bricht den ganzen Lauf ab. Danach: Testzeile unveraendert.
  -- ---------------------------------------------------------
  -- 6a: nur Zitat, kein Name
  v_failed := false;
  begin
    perform public.fn_reference_event_update(
      p_id => v_id_new, p_band_id => v_band_id, p_event_name => v_marker || '_NEU',
      p_location_name => 'Testlocation', p_city => 'Testort3', p_year => 2024,
      p_description => 'Testzusatz geaendert', p_kind => 'hochzeit',
      p_quote_text => 'nur Zitat', p_quote_author => null::text, p_quote_role => null::text);
  exception when sqlstate 'RE008' then
    v_failed := true;
  end;
  perform pg_temp.qt_assert(v_failed, '6a update nur mit Zitat -> RE008');
  perform pg_temp.qt_assert((select to_jsonb(x) from public.reference_events x where x.id = v_id_new) = v_snapshot,
    '6a Testzeile nach RE008 unveraendert');

  -- 6b: nur Name, kein Zitat
  v_failed := false;
  begin
    perform public.fn_reference_event_update(
      p_id => v_id_new, p_band_id => v_band_id, p_event_name => v_marker || '_NEU',
      p_location_name => 'Testlocation', p_city => 'Testort3', p_year => 2024,
      p_description => 'Testzusatz geaendert', p_kind => 'hochzeit',
      p_quote_text => null::text, p_quote_author => 'nur Name', p_quote_role => null::text);
  exception when sqlstate 'RE008' then
    v_failed := true;
  end;
  perform pg_temp.qt_assert(v_failed, '6b update nur mit Name -> RE008');
  perform pg_temp.qt_assert((select to_jsonb(x) from public.reference_events x where x.id = v_id_new) = v_snapshot,
    '6b Testzeile nach RE008 unveraendert');

  -- 6c: nur Funktion, weder Zitat noch Name
  v_failed := false;
  begin
    perform public.fn_reference_event_update(
      p_id => v_id_new, p_band_id => v_band_id, p_event_name => v_marker || '_NEU',
      p_location_name => 'Testlocation', p_city => 'Testort3', p_year => 2024,
      p_description => 'Testzusatz geaendert', p_kind => 'hochzeit',
      p_quote_text => null::text, p_quote_author => null::text, p_quote_role => 'nur Funktion');
  exception when sqlstate 'RE008' then
    v_failed := true;
  end;
  perform pg_temp.qt_assert(v_failed, '6c update nur mit Funktion -> RE008');
  perform pg_temp.qt_assert((select to_jsonb(x) from public.reference_events x where x.id = v_id_new) = v_snapshot,
    '6c Testzeile nach RE008 unveraendert');

  -- 6d: create nur mit Zitat -> RE008, keine neue Zeile
  v_failed := false;
  begin
    perform public.fn_reference_event_create(
      p_band_id => v_band_id, p_event_name => v_marker || '_FEHLER', p_location_name => null::text,
      p_city => null::text, p_year => null::integer, p_description => null::text, p_kind => 'sonstiges',
      p_quote_text => 'nur Zitat', p_quote_author => null::text, p_quote_role => null::text);
  exception when sqlstate 'RE008' then
    v_failed := true;
  end;
  perform pg_temp.qt_assert(v_failed, '6d create nur mit Zitat -> RE008');
  perform pg_temp.qt_assert((select count(*) from public.reference_events where band_id = v_band_id) = v_rows_now
    and not exists (select 1 from public.reference_events where event_name = v_marker || '_FEHLER'),
    '6d nach RE008 beim create keine neue Zeile');

  -- 6e: Zitat 801 Zeichen -> RE009
  v_failed := false;
  begin
    perform public.fn_reference_event_update(
      p_id => v_id_new, p_band_id => v_band_id, p_event_name => v_marker || '_NEU',
      p_location_name => 'Testlocation', p_city => 'Testort3', p_year => 2024,
      p_description => 'Testzusatz geaendert', p_kind => 'hochzeit',
      p_quote_text => repeat('a', 801), p_quote_author => 'Name', p_quote_role => null::text);
  exception when sqlstate 'RE009' then
    v_failed := true;
  end;
  perform pg_temp.qt_assert(v_failed, '6e update mit 801 Zeichen Zitat -> RE009');
  perform pg_temp.qt_assert((select to_jsonb(x) from public.reference_events x where x.id = v_id_new) = v_snapshot,
    '6e Testzeile nach RE009 unveraendert');

  -- 6f: Name 201 Zeichen -> RE009
  v_failed := false;
  begin
    perform public.fn_reference_event_update(
      p_id => v_id_new, p_band_id => v_band_id, p_event_name => v_marker || '_NEU',
      p_location_name => 'Testlocation', p_city => 'Testort3', p_year => 2024,
      p_description => 'Testzusatz geaendert', p_kind => 'hochzeit',
      p_quote_text => 'Zitat', p_quote_author => repeat('b', 201), p_quote_role => null::text);
  exception when sqlstate 'RE009' then
    v_failed := true;
  end;
  perform pg_temp.qt_assert(v_failed, '6f update mit 201 Zeichen Name -> RE009');
  perform pg_temp.qt_assert((select to_jsonb(x) from public.reference_events x where x.id = v_id_new) = v_snapshot,
    '6f Testzeile nach RE009 unveraendert');

  -- 6g: Funktion 201 Zeichen -> RE009
  v_failed := false;
  begin
    perform public.fn_reference_event_update(
      p_id => v_id_new, p_band_id => v_band_id, p_event_name => v_marker || '_NEU',
      p_location_name => 'Testlocation', p_city => 'Testort3', p_year => 2024,
      p_description => 'Testzusatz geaendert', p_kind => 'hochzeit',
      p_quote_text => 'Zitat', p_quote_author => 'Name', p_quote_role => repeat('c', 201));
  exception when sqlstate 'RE009' then
    v_failed := true;
  end;
  perform pg_temp.qt_assert(v_failed, '6g update mit 201 Zeichen Funktion -> RE009');
  perform pg_temp.qt_assert((select to_jsonb(x) from public.reference_events x where x.id = v_id_new) = v_snapshot,
    '6g Testzeile nach RE009 unveraendert');

  -- 6h: create mit 801 Zeichen Zitat -> RE009, keine neue Zeile
  v_failed := false;
  begin
    perform public.fn_reference_event_create(
      p_band_id => v_band_id, p_event_name => v_marker || '_FEHLER', p_location_name => null::text,
      p_city => null::text, p_year => null::integer, p_description => null::text, p_kind => 'sonstiges',
      p_quote_text => repeat('a', 801), p_quote_author => 'Name', p_quote_role => null::text);
  exception when sqlstate 'RE009' then
    v_failed := true;
  end;
  perform pg_temp.qt_assert(v_failed, '6h create mit 801 Zeichen Zitat -> RE009');
  perform pg_temp.qt_assert((select count(*) from public.reference_events where band_id = v_band_id) = v_rows_now
    and not exists (select 1 from public.reference_events where event_name = v_marker || '_FEHLER'),
    '6h nach RE009 beim create keine neue Zeile');

  -- ---------------------------------------------------------
  -- 7. Gesamtbilanz: genau die zwei Testreferenzen wurden angelegt, die
  --    bisherige Referenzliste der Band ist sonst unveraendert.
  -- ---------------------------------------------------------
  perform pg_temp.qt_assert(
    (select count(*) from public.reference_events where band_id = v_band_id) = v_rows_before + 2,
    '7a genau zwei Testreferenzen zusaetzlich vorhanden (werden per ROLLBACK entfernt)');
  perform pg_temp.qt_assert(
    (select count(*) from public.reference_events where event_name like 'ZZ_TEST_REFERENZZITAT_%') = 2,
    '7b nur die zwei Testreferenzen tragen den Testpraefix');

  raise notice 'ALLE PRUEFUNGEN BESTANDEN (Band-Slug %, anschliessend ROLLBACK).', v_slug;
end
$test$;

-- Ergebnistabelle der bestandenen Pruefungen (nur lesend)
select check_name, result from pg_temp.quote_test_report order by checked_at;

rollback;
