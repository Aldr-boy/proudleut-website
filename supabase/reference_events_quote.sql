-- ============================================================
-- reference_events_quote.sql
--
-- Status: NOCH NICHT AUSGEFUEHRT -- vorbereitet zur manuellen Ausfuehrung
-- durch den Repo-Owner im Supabase SQL Editor (erst TEST, dann Production).
-- Die Datei wird von keinem Skript und keinem Test gegen eine Datenbank
-- ausgefuehrt.
--
-- Zweck: Eine Referenz kann optional einen Veranstalter-O-Ton bekommen
-- (Zitat, Name, Funktion/Organisation). Das Zitat erscheint auf der
-- Bandseite direkt unter der Referenz. "description" (Zusatz) behaelt seine
-- bisherige Funktion und bleibt unveraendert.
--
-- Nur ERGAENZEND, nichts Bestehendes wird geaendert oder geloescht:
--   1. Drei neue nullable Textspalten auf public.reference_events:
--        quote_text   (max. 800 Zeichen)
--        quote_author (max. 200 Zeichen)
--        quote_role   (max. 200 Zeichen)
--      Regeln (als CHECK-Constraints UND in den RPCs geprueft):
--        - quote_text und quote_author sind entweder beide gesetzt oder
--          beide NULL.
--        - quote_role ist optional, setzt aber ein vollstaendiges Zitat
--          (text + author) voraus.
--        - Reine Leerraumwerte gelten als leer (-> NULL). Zeilenumbrueche
--          INNERHALB des Zitats bleiben erhalten (CRLF -> LF); bei Name und
--          Funktion wird Leerraum zu einem Leerzeichen zusammengezogen.
--   2. Zwei NEUE Ueberladungen (eigenstaendige Funktionen, ohne
--      Default-Argumente, daher eindeutig aufloesbar):
--        fn_reference_event_create(uuid, text, text, text, integer, text, text,
--                                  text, text, text)            -- 10 Argumente
--        fn_reference_event_update(uuid, uuid, text, text, text, integer, text, text,
--                                  text, text, text)            -- 11 Argumente
--      jeweils mit p_quote_text, p_quote_author, p_quote_role am Ende.
--   Die bisherigen Fassungen (create mit 5/6/7, update mit 6/7/8 Argumenten)
--   bleiben unveraendert bestehen. Sie fassen die Zitatspalten NICHT an:
--   create laesst sie NULL, update erhaelt gespeicherte Zitate. Alte Aufrufe
--   (App-Code vor diesem Release) laufen deshalb unveraendert weiter.
--   Die neue update-Ueberladung setzt die Zitatfelder dagegen immer aus den
--   Parametern: NULL/leer entfernt das Zitat bewusst vollstaendig.
--
-- Reihenfolge fuer den Rollout: ZUERST diese SQL-Datei ausfuehren, DANACH den
-- App-Code deployen (die Admin-Seite liest die neuen Spalten explizit).
--
-- Berechtigungen (Muster wie fn_reference_events_admin.sql /
-- reference_events_kind.sql): nur service_role darf die neuen Funktionen
-- ausfuehren; public, anon und authenticated erhalten kein EXECUTE
-- (authenticated bewusst ohne Rechte, solange es keine Benutzerkonten gibt).
-- Tabellenrechte aendern sich nicht: service_role hat weiterhin nur SELECT
-- auf reference_events, Schreiben laeuft ausschliesslich ueber die RPCs
-- (SECURITY DEFINER). Bestehende RLS-Regeln werden nicht angefasst.
--
-- Mehrfach ausfuehrbar (idempotent): ADD COLUMN IF NOT EXISTS, Constraints
-- nur falls nicht vorhanden, CREATE OR REPLACE FUNCTION, REVOKE/GRANT
-- wiederholbar. Alles in einer Transaktion: bei einem Fehler wird nichts
-- uebernommen.
-- ============================================================

begin;

-- ------------------------------------------------------------
-- 1. Spalten und Constraints
-- ------------------------------------------------------------
alter table public.reference_events
  add column if not exists quote_text   text,
  add column if not exists quote_author text,
  add column if not exists quote_role   text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'reference_events_quote_consistency_check'
      and conrelid = 'public.reference_events'::regclass
  ) then
    alter table public.reference_events
      add constraint reference_events_quote_consistency_check
      check (
        -- Zitat und Name gemeinsam vorhanden oder gemeinsam leer; die
        -- Funktion setzt ein vollstaendiges Zitat voraus.
        (quote_text is null and quote_author is null and quote_role is null)
        or (quote_text is not null and quote_author is not null)
      );
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'reference_events_quote_format_check'
      and conrelid = 'public.reference_events'::regclass
  ) then
    alter table public.reference_events
      add constraint reference_events_quote_format_check
      check (
        -- Keine reinen Leerraumwerte, Laengenlimits.
        (quote_text   is null or (btrim(quote_text,   E' \t\r\n') <> '' and char_length(quote_text)   <= 800))
        and (quote_author is null or (btrim(quote_author, E' \t\r\n') <> '' and char_length(quote_author) <= 200))
        and (quote_role   is null or (btrim(quote_role,   E' \t\r\n') <> '' and char_length(quote_role)   <= 200))
      );
  end if;
end
$$;

-- ------------------------------------------------------------
-- 2a. fn_reference_event_create -- NEUE Ueberladung mit Zitat (10 Argumente)
-- ------------------------------------------------------------
create or replace function public.fn_reference_event_create(
  p_band_id uuid,
  p_event_name text,
  p_location_name text,
  p_city text,
  p_year integer,
  p_description text,
  p_kind text,
  p_quote_text text,
  p_quote_author text,
  p_quote_role text
)
returns public.reference_events
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_event_name       text;
  v_location_name    text;
  v_city             text;
  v_description      text;
  v_kind             text;
  v_quote_text       text;
  v_quote_author     text;
  v_quote_role       text;
  v_next_sort_order  integer;
  v_row              public.reference_events;
begin
  perform 1 from public.bands b where b.id = p_band_id for update;
  if not found then
    raise exception 'reference_event_band_not_found'
      using errcode = 'RE001',
            detail = format('band_id=%s not found in public.bands', p_band_id);
  end if;

  v_event_name := coalesce(trim(p_event_name), '');
  if v_event_name = '' then
    raise exception 'reference_event_name_required'
      using errcode = 'RE002',
            detail = 'event_name must not be empty after trim';
  end if;

  v_location_name := nullif(trim(coalesce(p_location_name, '')), '');
  v_city := nullif(trim(coalesce(p_city, '')), '');
  v_description := nullif(trim(coalesce(p_description, '')), '');
  v_kind := coalesce(nullif(trim(coalesce(p_kind, '')), ''), 'sonstiges');

  if v_kind not in ('hochzeit', 'sonstiges') then
    raise exception 'reference_event_kind_invalid'
      using errcode = 'RE007',
            detail = format('kind=%s, expected hochzeit or sonstiges', p_kind);
  end if;

  if p_year is not null and (p_year < 1900 or p_year > 2100) then
    raise exception 'reference_event_year_out_of_range'
      using errcode = 'RE003',
            detail = format('year=%s, expected between 1900 and 2100', p_year);
  end if;

  -- Zitat: Leerraum aussen entfernen, Zeilenumbrueche innen erhalten (CRLF -> LF).
  v_quote_text := nullif(btrim(replace(coalesce(p_quote_text, ''), E'\r\n', E'\n'), E' \t\r\n'), '');
  v_quote_author := nullif(btrim(regexp_replace(coalesce(p_quote_author, ''), '\s+', ' ', 'g')), '');
  v_quote_role := nullif(btrim(regexp_replace(coalesce(p_quote_role, ''), '\s+', ' ', 'g')), '');

  if (v_quote_text is null) <> (v_quote_author is null)
     or (v_quote_role is not null and v_quote_text is null) then
    raise exception 'reference_event_quote_incomplete'
      using errcode = 'RE008',
            detail = 'quote_text and quote_author must be set together; quote_role requires both';
  end if;

  if char_length(coalesce(v_quote_text, '')) > 800
     or char_length(coalesce(v_quote_author, '')) > 200
     or char_length(coalesce(v_quote_role, '')) > 200 then
    raise exception 'reference_event_quote_too_long'
      using errcode = 'RE009',
            detail = 'quote_text max 800, quote_author and quote_role max 200 characters';
  end if;

  select coalesce(max(sort_order), 0) + 1
    into v_next_sort_order
  from public.reference_events
  where band_id = p_band_id;

  insert into public.reference_events (
    band_id, event_name, location_name, city, year, description, kind,
    quote_text, quote_author, quote_role, sort_order
  )
  values (
    p_band_id, v_event_name, v_location_name, v_city, p_year, v_description, v_kind,
    v_quote_text, v_quote_author, v_quote_role, v_next_sort_order
  )
  returning * into v_row;

  return v_row;
end;
$$;

-- ------------------------------------------------------------
-- 2b. fn_reference_event_update -- NEUE Ueberladung mit Zitat (11 Argumente)
-- ------------------------------------------------------------
create or replace function public.fn_reference_event_update(
  p_id uuid,
  p_band_id uuid,
  p_event_name text,
  p_location_name text,
  p_city text,
  p_year integer,
  p_description text,
  p_kind text,
  p_quote_text text,
  p_quote_author text,
  p_quote_role text
)
returns public.reference_events
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_existing_band_id uuid;
  v_event_name       text;
  v_location_name    text;
  v_city             text;
  v_description      text;
  v_kind             text;
  v_quote_text       text;
  v_quote_author     text;
  v_quote_role       text;
  v_row              public.reference_events;
begin
  perform 1 from public.bands b where b.id = p_band_id for update;
  if not found then
    raise exception 'reference_event_band_not_found'
      using errcode = 'RE001',
            detail = format('band_id=%s not found in public.bands', p_band_id);
  end if;

  select re.band_id into v_existing_band_id
  from public.reference_events re
  where re.id = p_id
  for update;

  if not found then
    raise exception 'reference_event_not_found'
      using errcode = 'RE004',
            detail = format('id=%s not found in public.reference_events', p_id);
  end if;

  if v_existing_band_id is distinct from p_band_id then
    raise exception 'reference_event_wrong_band'
      using errcode = 'RE005',
            detail = format('id=%s belongs to band_id=%s, not %s', p_id, v_existing_band_id, p_band_id);
  end if;

  v_event_name := coalesce(trim(p_event_name), '');
  if v_event_name = '' then
    raise exception 'reference_event_name_required'
      using errcode = 'RE002',
            detail = 'event_name must not be empty after trim';
  end if;

  v_location_name := nullif(trim(coalesce(p_location_name, '')), '');
  v_city := nullif(trim(coalesce(p_city, '')), '');
  v_description := nullif(trim(coalesce(p_description, '')), '');
  v_kind := coalesce(nullif(trim(coalesce(p_kind, '')), ''), 'sonstiges');

  if v_kind not in ('hochzeit', 'sonstiges') then
    raise exception 'reference_event_kind_invalid'
      using errcode = 'RE007',
            detail = format('kind=%s, expected hochzeit or sonstiges', p_kind);
  end if;

  if p_year is not null and (p_year < 1900 or p_year > 2100) then
    raise exception 'reference_event_year_out_of_range'
      using errcode = 'RE003',
            detail = format('year=%s, expected between 1900 and 2100', p_year);
  end if;

  -- Zitat: Leerraum aussen entfernen, Zeilenumbrueche innen erhalten (CRLF -> LF).
  v_quote_text := nullif(btrim(replace(coalesce(p_quote_text, ''), E'\r\n', E'\n'), E' \t\r\n'), '');
  v_quote_author := nullif(btrim(regexp_replace(coalesce(p_quote_author, ''), '\s+', ' ', 'g')), '');
  v_quote_role := nullif(btrim(regexp_replace(coalesce(p_quote_role, ''), '\s+', ' ', 'g')), '');

  if (v_quote_text is null) <> (v_quote_author is null)
     or (v_quote_role is not null and v_quote_text is null) then
    raise exception 'reference_event_quote_incomplete'
      using errcode = 'RE008',
            detail = 'quote_text and quote_author must be set together; quote_role requires both';
  end if;

  if char_length(coalesce(v_quote_text, '')) > 800
     or char_length(coalesce(v_quote_author, '')) > 200
     or char_length(coalesce(v_quote_role, '')) > 200 then
    raise exception 'reference_event_quote_too_long'
      using errcode = 'RE009',
            detail = 'quote_text max 800, quote_author and quote_role max 200 characters';
  end if;

  -- event_type_id, url, is_featured, sort_order bleiben unangetastet. Die
  -- Zitatfelder werden immer aus den Parametern gesetzt (NULL = Zitat
  -- bewusst entfernt).
  update public.reference_events
     set event_name    = v_event_name,
         location_name = v_location_name,
         city          = v_city,
         year          = p_year,
         description   = v_description,
         kind          = v_kind,
         quote_text    = v_quote_text,
         quote_author  = v_quote_author,
         quote_role    = v_quote_role,
         updated_at    = now()
   where id = p_id
     and band_id = p_band_id
  returning * into v_row;

  return v_row;
end;
$$;

-- ------------------------------------------------------------
-- 3. Berechtigungen -- nur service_role darf die neuen Funktionen ausfuehren.
-- ------------------------------------------------------------
revoke all on function public.fn_reference_event_create(uuid, text, text, text, integer, text, text, text, text, text) from public;
revoke all on function public.fn_reference_event_create(uuid, text, text, text, integer, text, text, text, text, text) from anon;
revoke all on function public.fn_reference_event_create(uuid, text, text, text, integer, text, text, text, text, text) from authenticated;
grant execute on function public.fn_reference_event_create(uuid, text, text, text, integer, text, text, text, text, text) to service_role;

revoke all on function public.fn_reference_event_update(uuid, uuid, text, text, text, integer, text, text, text, text, text) from public;
revoke all on function public.fn_reference_event_update(uuid, uuid, text, text, text, integer, text, text, text, text, text) from anon;
revoke all on function public.fn_reference_event_update(uuid, uuid, text, text, text, integer, text, text, text, text, text) from authenticated;
grant execute on function public.fn_reference_event_update(uuid, uuid, text, text, text, integer, text, text, text, text, text) to service_role;

commit;

-- ------------------------------------------------------------
-- Kontrolle (nur lesend; liefert eine Ergebnistabelle im SQL Editor).
-- Erwartet: spalten = 3, zitate = 0 (vor der ersten Pflege),
-- funktionsfassungen = 8 (create mit 5/6/7/10 und update mit 6/7/8/11 Argumenten).
-- ------------------------------------------------------------
select
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'reference_events'
      and column_name in ('quote_text', 'quote_author', 'quote_role'))   as spalten,
  (select count(*) from public.reference_events where quote_text is not null) as zitate,
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('fn_reference_event_create', 'fn_reference_event_update')) as funktionsfassungen;
