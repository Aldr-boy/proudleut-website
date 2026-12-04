import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  normalizeReferenceEventQuote,
  parseReferenceEventQuoteInput,
  weddingReferenceQuotes,
} from './referenceEventQuote.ts'
import { referenceEventSublines } from './bandReferenceEventSubline.ts'
import type { ReferenceEvent } from '../types/band.ts'

// --- Lesepfad -------------------------------------------------------------

test('normalizeReferenceEventQuote: Zitat + Name -> Block, Funktion optional', () => {
  assert.deepEqual(normalizeReferenceEventQuote({ quote_text: 'Super Abend', quote_author: 'Anna' }), {
    text: 'Super Abend',
    author: 'Anna',
  })
  assert.deepEqual(
    normalizeReferenceEventQuote({ quote_text: 'Super Abend', quote_author: 'Anna', quote_role: 'Festleitung' }),
    { text: 'Super Abend', author: 'Anna', role: 'Festleitung' },
  )
})

test('normalizeReferenceEventQuote: ohne Zitat oder ohne Name kein Block; Funktion allein nie', () => {
  assert.equal(normalizeReferenceEventQuote({}), undefined)
  assert.equal(normalizeReferenceEventQuote({ quote_text: 'Super', quote_author: null }), undefined)
  assert.equal(normalizeReferenceEventQuote({ quote_text: null, quote_author: 'Anna' }), undefined)
  assert.equal(normalizeReferenceEventQuote({ quote_text: '  ', quote_author: 'Anna' }), undefined)
  assert.equal(normalizeReferenceEventQuote({ quote_role: 'Festleitung' }), undefined)
})

test('normalizeReferenceEventQuote: Zeilenumbrueche im Zitat bleiben erhalten', () => {
  const q = normalizeReferenceEventQuote({ quote_text: ' Zeile 1\r\n\r\nZeile 2 \n', quote_author: 'Anna' })
  assert.equal(q?.text, 'Zeile 1\n\nZeile 2')
})

test('Referenz ohne Zitat behaelt ihre bisherige Unterzeilen-Darstellung (Zitat beeinflusst Sublines nicht)', () => {
  const ev = { venue: 'Stadtpark', city: 'Regensburg', year: 2024 }
  assert.deepEqual(referenceEventSublines(ev), ['Stadtpark, Regensburg · 2024'])
  assert.deepEqual(referenceEventSublines({ ...ev, quote: { text: 'x', author: 'y' } } as typeof ev), [
    'Stadtpark, Regensburg · 2024',
  ])
})

// --- Schreibpfad: Bearbeiten, Erhalten, bewusstes Entfernen ----------------

test('parseReferenceEventQuoteInput: vollstaendiges Zitat wird normalisiert, Umbrueche bleiben', () => {
  const r = parseReferenceEventQuoteInput({ text: ' Zeile 1\r\n\r\nZeile 2 ', author: '  Anna   Muster ', role: ' ' })
  assert.deepEqual(r, { ok: true, value: { text: 'Zeile 1\n\nZeile 2', author: 'Anna Muster', role: null } })
})

test('parseReferenceEventQuoteInput: Erhalten -- unveraenderte vorbelegte Werte werden unveraendert zurueckgegeben', () => {
  const r = parseReferenceEventQuoteInput({ text: 'Super Abend', author: 'Anna', role: 'Festleitung' })
  assert.deepEqual(r, { ok: true, value: { text: 'Super Abend', author: 'Anna', role: 'Festleitung' } })
})

test('parseReferenceEventQuoteInput: alle drei leer (auch nur Leerraum / fehlend) entfernt das Zitat bewusst', () => {
  const cleared = { ok: true, value: { text: null, author: null, role: null } }
  assert.deepEqual(parseReferenceEventQuoteInput({ text: '', author: '', role: '' }), cleared)
  assert.deepEqual(parseReferenceEventQuoteInput({ text: ' \n ', author: '\t', role: ' ' }), cleared)
  assert.deepEqual(parseReferenceEventQuoteInput({}), cleared)
})

test('parseReferenceEventQuoteInput: Zitat und Name nur gemeinsam; Funktion setzt beide voraus', () => {
  const incomplete = { ok: false, error: 'reference_event_quote_incomplete' }
  assert.deepEqual(parseReferenceEventQuoteInput({ text: 'Super', author: '' }), incomplete)
  assert.deepEqual(parseReferenceEventQuoteInput({ text: '', author: 'Anna' }), incomplete)
  assert.deepEqual(parseReferenceEventQuoteInput({ role: 'Festleitung' }), incomplete)
  assert.deepEqual(parseReferenceEventQuoteInput({ text: 'Super', role: 'Festleitung' }), incomplete)
})

test('parseReferenceEventQuoteInput: Laengenlimits 800 / 200 / 200', () => {
  const tooLong = { ok: false, error: 'reference_event_quote_too_long' }
  assert.equal(parseReferenceEventQuoteInput({ text: 'a'.repeat(800), author: 'A' }).ok, true)
  assert.deepEqual(parseReferenceEventQuoteInput({ text: 'a'.repeat(801), author: 'A' }), tooLong)
  assert.deepEqual(parseReferenceEventQuoteInput({ text: 'a', author: 'b'.repeat(201) }), tooLong)
  assert.deepEqual(parseReferenceEventQuoteInput({ text: 'a', author: 'b', role: 'c'.repeat(201) }), tooLong)
})

// --- Hochzeitsblock ---------------------------------------------------------

test('weddingReferenceQuotes: nur Hochzeits-Referenzen mit Zitat, Bezug = Location/Ort, sonst Name', () => {
  const q = { text: 'Toll', author: 'Anna' }
  const events: ReferenceEvent[] = [
    { eventName: 'A', venue: 'Schloss', city: 'Landshut', kind: 'hochzeit', quote: q },
    { eventName: 'B', kind: 'hochzeit', quote: q },
    { eventName: 'C', venue: 'X', kind: 'hochzeit' },
    { eventName: 'D', venue: 'Y', kind: 'sonstiges', quote: q },
  ]
  assert.deepEqual(weddingReferenceQuotes(events), [
    { label: 'Schloss, Landshut', quote: q },
    { label: 'B', quote: q },
  ])
})
