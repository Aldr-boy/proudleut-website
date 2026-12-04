-- ============================================================
-- reference_events_quote_rueckbau.sql
--
-- Status: NOCH NICHT AUSGEFUEHRT. NUR fuer den separat freigegebenen
-- Bedarfsfall -- nicht Teil des normalen Rollouts.
--
-- Zweck: Entfernt AUSSCHLIESSLICH die zwei durch
-- supabase/reference_events_quote.sql angelegten Funktionsfassungen:
--   public.fn_reference_event_create(uuid, text, text, text, integer, text, text, text, text, text)
--   public.fn_reference_event_update(uuid, uuid, text, text, text, integer, text, text, text, text, text)
-- Ohne CASCADE: Gibt es Abhaengigkeiten, bricht DROP FUNCTION mit einem
-- Fehler ab, statt etwas Zusaetzliches mitzuloeschen.
--
-- BLEIBT ERHALTEN: die Spalten quote_text, quote_author, quote_role, die
-- Constraints reference_events_quote_consistency_check und
-- reference_events_quote_format_check, alle gespeicherten Zitate, alle
-- bisherigen Funktionsfassungen (create 5/6/7, update 6/7/8, delete, move)
-- und alle Rechte.
--
-- REIHENFOLGE (wichtig):
--   1. Ist der neue App-Code (feat/referenz-zitate) bereits deployed, ZUERST
--      wieder den vorigen App-Stand aktivieren (Vercel-Rollback bzw. Revert
--      des Deployments). Der neue Admin-Code ruft die zu entfernenden
--      10-/11-Argument-Fassungen auf; ohne sie schlagen Anlegen und
--      Speichern von Referenzen im Admin fehl ("function not found").
--      Der vorige App-Stand nutzt nur die bisherigen Fassungen, die
--      unveraendert bleiben; gespeicherte Zitate bleiben dabei erhalten
--      (die bisherige update-Fassung fasst die Zitatspalten nicht an),
--      werden aber nicht angezeigt.
--   2. Danach diese Datei ausfuehren.
--   3. Optional danach reference_events_quote_vorher.sql erneut laufen
--      lassen: Die Zeilen mit marker = 'NEU (Zitat-Migration)' sind weg,
--      alle 'bestehend'-Zeilen sind unveraendert (gleicher def_md5).
--
-- Die Sicherheitsabfrage unten bricht VOR dem DROP ab, wenn nicht genau die
-- erwarteten Fassungen vorhanden sind (z. B. weil die bisherigen Fassungen
-- fehlen: dann wuerde der Rueckbau den Admin ganz ohne RPC zuruecklassen).
--
-- Alles in einer Transaktion: bei einem Fehler wird nichts uebernommen.
-- Bleibt nach einem Fehler eine Transaktion offen (Supabase SQL Editor),
-- einmalig "rollback;" ausfuehren.
-- ============================================================

begin;

do $guard$
begin
  if to_regprocedure('public.fn_reference_event_create(uuid, text, text, text, integer, text, text, text, text, text)') is null
     or to_regprocedure('public.fn_reference_event_update(uuid, uuid, text, text, text, integer, text, text, text, text, text)') is null then
    raise exception 'ABBRUCH: die neuen Fassungen (10/11 Argumente) existieren nicht (mehr) -- nichts zu entfernen.';
  end if;

  if to_regprocedure('public.fn_reference_event_create(uuid, text, text, text, integer, text, text)') is null
     or to_regprocedure('public.fn_reference_event_update(uuid, uuid, text, text, text, integer, text, text)') is null then
    raise exception 'ABBRUCH: die bisherigen Fassungen (create 7 Argumente, update 8 Argumente) fehlen -- Rueckbau wuerde den Admin ohne funktionierende RPC lassen.';
  end if;
end
$guard$;

drop function public.fn_reference_event_create(uuid, text, text, text, integer, text, text, text, text, text);
drop function public.fn_reference_event_update(uuid, uuid, text, text, text, integer, text, text, text, text, text);

commit;

-- Kontrolle (nur lesend). Erwartet: neue_fassungen = 0, bestehende_fassungen
-- unveraendert gegenueber der Aufnahme aus reference_events_quote_vorher.sql,
-- zitate_erhalten = Anzahl der vor dem Rueckbau gespeicherten Zitate.
select
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('fn_reference_event_create', 'fn_reference_event_update')
      and pg_get_function_arguments(p.oid) like '%p_quote_text%')   as neue_fassungen,
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('fn_reference_event_create', 'fn_reference_event_update')
      and pg_get_function_arguments(p.oid) not like '%p_quote_text%') as bestehende_fassungen,
  (select count(*) from public.reference_events where quote_text is not null) as zitate_erhalten;
