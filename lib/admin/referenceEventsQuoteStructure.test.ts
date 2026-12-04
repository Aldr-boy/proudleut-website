import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

// Strukturpruefung fuer den Referenz-Zitat-Release (supabase/reference_events_quote.sql,
// Admin-Formular, Actions, Anzeige). Gleiches Muster wie
// referenceEventsAdminSqlStructure.test.ts: Quelldateien per readFileSync,
// keine Datenbankausfuehrung.
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const read = (...p: string[]) => readFileSync(path.join(root, ...p), 'utf8').replace(/\r\n/g, '\n')

const sql = read('supabase', 'reference_events_quote.sql')
const actions = read('app', 'admin', 'bands', '[id]', 'actions.ts')
const adminPage = read('app', 'admin', 'bands', '[id]', 'page.tsx')
const editor = read('app', 'admin', 'bands', '[id]', 'ReferenceEventsEditorSection.tsx')
const display = read('components', 'band', 'BandReferenceEvents.tsx')
const wedding = read('components', 'band', 'BandWeddingModule.tsx')
const normalize = read('lib', 'supabase', 'normalizeBand.ts')

function functionBodies(name: string): string[] {
  const marker = `create or replace function public.${name}(`
  const out: string[] = []
  let from = 0
  for (;;) {
    const i = sql.indexOf(marker, from)
    if (i === -1) break
    const end = sql.indexOf('\n$$;', i)
    assert.ok(end > i)
    out.push(sql.slice(i, end + 4))
    from = end + 4
  }
  return out
}

function actionBody(name: string): string {
  const start = actions.indexOf(`export async function ${name}(`)
  assert.ok(start >= 0)
  const next = actions.indexOf('\nexport async function ', start + 10)
  return actions.slice(start, next === -1 ? undefined : next)
}

test('SQL: drei nullable Textspalten, idempotent, Transaktion, keine Datenaenderung an bestehenden Zeilen', () => {
  for (const col of ['quote_text', 'quote_author', 'quote_role']) {
    assert.match(sql, new RegExp(`add column if not exists[\\s\\S]*${col}\\s+text[,;]`))
  }
  assert.ok(!/quote_(text|author|role)\s+text\s+not null/i.test(sql))
  assert.match(sql, /^begin;$/m)
  assert.match(sql, /^commit;$/m)
  assert.ok(!/\b(drop|truncate|delete\s+from)\b/i.test(sql.replace(/--.*$/gm, '')), 'kein DROP/TRUNCATE/DELETE')
})

test('SQL: Constraints fuer Zusammengehoerigkeit, Leerraum und Laengen 800/200/200', () => {
  assert.match(sql, /reference_events_quote_consistency_check/)
  assert.match(sql, /quote_text is not null and quote_author is not null/)
  assert.match(sql, /char_length\(quote_text\)\s+<= 800/)
  assert.match(sql, /char_length\(quote_author\) <= 200/)
  assert.match(sql, /char_length\(quote_role\)\s+<= 200/)
})

test('SQL: genau je eine neue create-(10 Arg.) und update-Ueberladung (11 Arg.), ohne Default-Argumente', () => {
  const creates = functionBodies('fn_reference_event_create')
  const updates = functionBodies('fn_reference_event_update')
  assert.equal(creates.length, 1)
  assert.equal(updates.length, 1)
  const count = (body: string) => (body.slice(body.indexOf('('), body.indexOf(')\nreturns')).match(/\bp_\w+/g) ?? []).length
  assert.equal(count(creates[0]), 10)
  assert.equal(count(updates[0]), 11)
  for (const b of [...creates, ...updates]) {
    assert.ok(!/\bdefault\b/i.test(b.slice(0, b.indexOf('returns'))), 'keine Default-Argumente')
    assert.match(b, /p_quote_text text,\s*p_quote_author text,\s*p_quote_role text\s*\)/)
    assert.match(b, /security definer/)
    assert.match(b, /RE008/)
    assert.match(b, /RE009/)
  }
})

test('SQL: update setzt Zitatfelder aus den Parametern (bewusstes Entfernen), laesst event_type_id/url/is_featured/sort_order unangetastet', () => {
  const body = functionBodies('fn_reference_event_update')[0]
  const set = body.slice(body.indexOf('update public.reference_events'), body.indexOf('returning * into v_row'))
  assert.match(set, /quote_text\s+= v_quote_text/)
  assert.match(set, /quote_author\s+= v_quote_author/)
  assert.match(set, /quote_role\s+= v_quote_role/)
  for (const f of ['event_type_id', 'url', 'is_featured', 'sort_order']) assert.ok(!set.includes(f), `${f} darf nicht gesetzt werden`)
})

test('SQL: alte Ueberladungen werden nicht angefasst (nur die neuen Signaturen kommen vor)', () => {
  const sigs = sql.match(/fn_reference_event_(create|update)\(([^)]*)\)/g) ?? []
  for (const s of sigs.filter((x) => x.includes('uuid'))) {
    const n = s.split(',').length
    assert.ok(n === 10 || n === 11, `unerwartete Signatur: ${s}`)
  }
})

test('SQL: nur service_role bekommt EXECUTE auf die neuen Funktionen', () => {
  assert.equal((sql.match(/grant execute on function/g) ?? []).length, 2)
  assert.equal((sql.match(/to service_role;/g) ?? []).length, 2)
  assert.ok(!/grant[^;]*to (anon|authenticated|public)/i.test(sql))
  assert.equal((sql.match(/from anon;/g) ?? []).length, 2)
  assert.equal((sql.match(/from authenticated;/g) ?? []).length, 2)
  assert.equal((sql.match(/from public;/g) ?? []).length, 2)
})

test('Actions: create und update senden p_quote_* an die RPC, nach Vorpruefung, mit Fehler-Redirect', () => {
  for (const name of ['createReferenceEventAction', 'updateReferenceEventAction']) {
    const body = actionBody(name)
    assert.match(body, /parseReferenceEventQuote\(formData\)/)
    assert.match(body, /p_quote_text: quoteField\.value\.text,/)
    assert.match(body, /p_quote_author: quoteField\.value\.author,/)
    assert.match(body, /p_quote_role: quoteField\.value\.role,/)
    assert.ok(body.indexOf('parseReferenceEventQuote(formData)') < body.indexOf('client.rpc('))
    assert.match(body, /referenceEventErrorRedirect\(bandRow\.id, quoteField\.error\)/)
  }
  assert.match(actions, /RE008: 'reference_event_quote_incomplete'/)
  assert.match(actions, /RE009: 'reference_event_quote_too_long'/)
})

test('Admin-Seite: laedt die drei Zitatspalten und gibt sie ans Formular weiter; Fehlertexte vorhanden', () => {
  assert.match(adminPage, /description, quote_text, quote_author, quote_role, kind/)
  assert.match(adminPage, /quoteText: row\.quote_text \?\? undefined/)
  assert.match(adminPage, /quoteAuthor: row\.quote_author \?\? undefined/)
  assert.match(adminPage, /quoteRole: row\.quote_role \?\? undefined/)
  assert.match(adminPage, /reference_event_quote_incomplete:/)
  assert.match(adminPage, /reference_event_quote_too_long:/)
})

test('Formular: Zitat (mehrzeilig), Name, Funktion/Organisation im Anlegen- und im Bearbeiten-Formular, Bearbeiten vorbelegt', () => {
  assert.match(editor, /<textarea[\s\S]*name="quote_text"/)
  assert.match(editor, /name="quote_author"/)
  assert.match(editor, /name="quote_role"/)
  assert.match(editor, /Funktion \/ Organisation/)
  assert.match(editor, /<QuoteFields idPrefix="new_reference_event" \/>/)
  assert.match(editor, /quoteText=\{referenceEvent\.quoteText\}/)
  assert.match(editor, /quoteAuthor=\{referenceEvent\.quoteAuthor\}/)
  assert.match(editor, /quoteRole=\{referenceEvent\.quoteRole\}/)
  assert.match(editor, /defaultValue=\{quoteText \?\? ''\}/)
  // "Zusatz" bleibt unveraendert
  assert.equal((editor.match(/name="description"/g) ?? []).length, 2)
})

test('Lesepfad und Anzeige: normalizeBand liefert quote; Referenzliste und Hochzeitsblock rendern ReferenceQuote nur bei vorhandenem Zitat', () => {
  assert.match(normalize, /quote:\s+normalizeReferenceEventQuote\(re\)/)
  assert.match(display, /\{ev\.quote && <ReferenceQuote quote=\{ev\.quote\} \/>\}/)
  assert.match(wedding, /weddingReferenceQuotes\(band\.referenceEvents\)/)
  assert.match(wedding, /quotes\.length > 0 &&/)
  assert.match(wedding, /<ReferenceQuote quote=\{quote\} \/>/)
})

test('Kein Review-/Rating-Markup und kein JSON-LD fuer Referenzen/Zitate', () => {
  const jsonLd = read('lib', 'seo', 'jsonLd.ts')
  const quoteComponent = read('components', 'band', 'ReferenceQuote.tsx')
  assert.ok(!/quote_|quoteText|ReferenceEventQuote/.test(jsonLd))
  assert.ok(!/itemProp|itemprop|application\/ld\+json|Review|Rating/.test(quoteComponent))
})
