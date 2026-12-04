-- ============================================================
-- reference_events_quote_vorher.sql
--
-- Status: NOCH NICHT AUSGEFUEHRT. Rein LESENDE Ist-Aufnahme (ein einziges
-- SELECT, kein INSERT/UPDATE/DELETE/DDL, keine temporaeren Objekte).
--
-- Zweck: Vor der Migration supabase/reference_events_quote.sql einmal
-- ausfuehren (Ergebnis speichern, z. B. als CSV/Screenshot) und NACH der
-- Migration erneut ausfuehren. Der Vergleich zeigt:
--   - Die beiden neuen Fassungen sind eindeutig erkennbar: Spalte "marker"
--     = 'NEU (Zitat-Migration)' (Argumentliste enthaelt p_quote_text).
--     Erwartet nachher genau 2 solche Zeilen:
--       fn_reference_event_create(... 10 Argumente)
--       fn_reference_event_update(... 11 Argumente)
--   - Jede bestehende Fassung (marker = 'bestehend') muss VORHER und
--     NACHHER identisch sein: gleiche identity_args, arg_names,
--     defaults, security_definer, owner, acl, effective_execute_* und
--     vor allem gleiche def_md5 (Hash der kompletten Funktionsdefinition).
--     Ein anderer def_md5 oder eine andere acl bei einer bestehenden
--     Fassung bedeutet: die Migration hat Bestehendes veraendert.
--
-- Abschnitte (Spalte "section"):
--   function    je Funktionsfassung eine Zeile (Schema, Name, exakte
--               Identitaetssignatur, Argumentnamen, Defaults, SECURITY
--               DEFINER, Besitzer, rohe ACL, EXECUTE-Recht fuer service_role,
--               anon, authenticated, Grant an PUBLIC)
--   column      Spalten von public.reference_events
--   constraint  CHECK/FK/PK-Constraints von public.reference_events
--   trigger     Nicht-interne Trigger auf public.reference_events und
--               public.bands (Nebenwirkungs-Inventur fuer den Test)
--   table_priv  Tabellenrechte von service_role, anon, authenticated
--   summary     Anzahl Fassungen je Funktionsname
--
-- Erwartung vorher: summary create = 3 (5/6/7 Arg.), update = 3 (6/7/8 Arg.)
-- laut Repo-Stand; die echte Zahl in Produktion ist der Referenzwert.
-- Erwartung nachher: create = 4, update = 4 und genau 2 Zeilen mit
-- marker = 'NEU (Zitat-Migration)'.
--
-- Hinweis: effective_execute_* ist das tatsaechlich wirksame Recht
-- (has_function_privilege, beruecksichtigt auch den Grant an PUBLIC).
-- public_execute zeigt getrennt, ob PUBLIC selbst EXECUTE hat (ACL leer =
-- Postgres-Standard = PUBLIC darf ausfuehren).
-- ============================================================

with fn as (
  select
    p.oid,
    n.nspname,
    p.proname,
    pg_get_function_identity_arguments(p.oid) as identity_args,
    pg_get_function_arguments(p.oid)          as full_args,
    p.proargnames,
    p.pronargs,
    p.pronargdefaults,
    p.prosecdef,
    p.proconfig,
    pg_get_userbyid(p.proowner)               as owner,
    p.proacl,
    md5(pg_get_functiondef(p.oid))            as def_md5
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname in (
      'fn_reference_event_create',
      'fn_reference_event_update',
      'fn_reference_event_delete',
      'fn_reference_event_move'
    )
),
function_rows as (
  select
    'function'::text as section,
    nspname || '.' || proname || '(' || identity_args || ')' as item,
    jsonb_build_object(
      'marker', case when full_args like '%p_quote_text%' then 'NEU (Zitat-Migration)' else 'bestehend' end,
      'schema', nspname,
      'name', proname,
      'identity_args', identity_args,
      'arg_names', to_jsonb(proargnames),
      'nargs', pronargs,
      'default_args_count', pronargdefaults,
      'full_args_with_defaults', full_args,
      'security_definer', prosecdef,
      'config', to_jsonb(proconfig),
      'owner', owner,
      'acl', proacl::text,
      'public_execute', (proacl is null) or exists (
        select 1 from aclexplode(proacl) a where a.grantee = 0 and a.privilege_type = 'EXECUTE'
      ),
      'effective_execute_service_role', has_function_privilege('service_role', oid, 'EXECUTE'),
      'effective_execute_anon', has_function_privilege('anon', oid, 'EXECUTE'),
      'effective_execute_authenticated', has_function_privilege('authenticated', oid, 'EXECUTE'),
      'def_md5', def_md5
    ) as detail
  from fn
),
column_rows as (
  select
    'column'::text,
    c.column_name::text,
    jsonb_build_object(
      'position', c.ordinal_position,
      'data_type', c.data_type,
      'nullable', c.is_nullable,
      'default', c.column_default
    )
  from information_schema.columns c
  where c.table_schema = 'public' and c.table_name = 'reference_events'
),
constraint_rows as (
  select
    'constraint'::text,
    con.conname::text,
    jsonb_build_object('type', con.contype::text, 'definition', pg_get_constraintdef(con.oid))
  from pg_constraint con
  where con.conrelid = 'public.reference_events'::regclass
),
trigger_rows as (
  select
    'trigger'::text,
    t.tgrelid::regclass::text || '.' || t.tgname,
    jsonb_build_object('definition', pg_get_triggerdef(t.oid), 'enabled', t.tgenabled::text)
  from pg_trigger t
  where t.tgrelid in ('public.reference_events'::regclass, 'public.bands'::regclass)
    and not t.tgisinternal
),
table_priv_rows as (
  select
    'table_priv'::text,
    r.role_name,
    jsonb_build_object(
      'select', has_table_privilege(r.role_name, 'public.reference_events', 'SELECT'),
      'insert', has_table_privilege(r.role_name, 'public.reference_events', 'INSERT'),
      'update', has_table_privilege(r.role_name, 'public.reference_events', 'UPDATE'),
      'delete', has_table_privilege(r.role_name, 'public.reference_events', 'DELETE')
    )
  from (values ('service_role'), ('anon'), ('authenticated')) as r(role_name)
),
summary_rows as (
  select
    'summary'::text,
    proname::text,
    jsonb_build_object(
      'fassungen', count(*),
      'davon_neu', count(*) filter (where full_args like '%p_quote_text%')
    )
  from fn
  group by proname
)
select * from function_rows
union all select * from column_rows
union all select * from constraint_rows
union all select * from trigger_rows
union all select * from table_priv_rows
union all select * from summary_rows
order by 1, 2;
