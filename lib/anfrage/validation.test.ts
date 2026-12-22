import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  parseAnfrageSubmission,
  validateBandSlugs,
  isValidEmail,
  isValidIdempotencyKey,
  isLikelyBotSubmission,
  hasCrlf,
  parseElapsedMs,
  detectBotSuspicion,
  BOT_SUSPECT_MESSAGES,
} from './validation.ts'
import { readFileSync } from 'node:fs'

function validBase(overrides: Record<string, unknown> = {}) {
  return {
    idempotencyKey: 'web-12345678',
    bandSlugs: ['band-eins'],
    anlass: 'Hochzeit',
    datumText: '20.06.2027',
    location: 'Festscheune',
    plzOrt: '80331 München',
    gaestezahl: '120',
    spielzeit: '19-23 Uhr',
    nachricht: 'Freuen uns auf euch!',
    vorname: 'Anna',
    nachname: 'Müller',
    email: 'anna@beispiel.de',
    telefon: '0151 1234567',
    datenschutz: true,
    firmaHidden: '',
    websiteHidden: '',
    elapsedMs: 5000,
    ...overrides,
  }
}

// ── Bandauswahl (0/1/8/9 Bands, Duplikate) ──────────────────────────────

test('validateBandSlugs: 0 Bands wird abgelehnt', () => {
  const result = validateBandSlugs([])
  assert.equal(result.ok, false)
})

test('validateBandSlugs: 1 Band wird akzeptiert', () => {
  const result = validateBandSlugs(['band-eins'])
  assert.deepEqual(result, { ok: true, slugs: ['band-eins'] })
})

test('validateBandSlugs: genau 8 Bands werden akzeptiert', () => {
  const slugs = Array.from({ length: 8 }, (_, i) => `band-${i}`)
  const result = validateBandSlugs(slugs)
  assert.equal(result.ok, true)
})

test('validateBandSlugs: 9 Bands werden abgelehnt', () => {
  const slugs = Array.from({ length: 9 }, (_, i) => `band-${i}`)
  const result = validateBandSlugs(slugs)
  assert.equal(result.ok, false)
})

test('validateBandSlugs: doppelte Band-ID wird abgelehnt', () => {
  const result = validateBandSlugs(['band-eins', 'band-eins'])
  assert.equal(result.ok, false)
})

test('validateBandSlugs: ungueltiges Slug-Format wird abgelehnt', () => {
  const result = validateBandSlugs(['Band Eins!'])
  assert.equal(result.ok, false)
})

// ── E-Mail / CRLF ────────────────────────────────────────────────────────

test('isValidEmail: gueltige Adresse', () => {
  assert.equal(isValidEmail('anna@beispiel.de'), true)
})

test('isValidEmail: ungueltiges Format wird abgelehnt', () => {
  assert.equal(isValidEmail('nicht-valide'), false)
})

test('isValidEmail: CR/LF-Injection wird abgelehnt', () => {
  assert.equal(isValidEmail('anna@beispiel.de\r\nBcc: boese@example.com'), false)
})

test('hasCrlf erkennt eingebettete Zeilenumbrueche', () => {
  assert.equal(hasCrlf('Zeile1\r\nZeile2'), true)
  assert.equal(hasCrlf('einzeilig'), false)
})

// ── Idempotency-Key-Format ───────────────────────────────────────────────

test('isValidIdempotencyKey: gueltiger Key', () => {
  assert.equal(isValidIdempotencyKey('web-12345678'), true)
})

test('isValidIdempotencyKey: zu kurz wird abgelehnt', () => {
  assert.equal(isValidIdempotencyKey('short'), false)
})

test('isValidIdempotencyKey: ungueltige Zeichen werden abgelehnt', () => {
  assert.equal(isValidIdempotencyKey('web 12345678!'), false)
})

// ── Bot-Erkennung (Honeypot / Timing) ────────────────────────────────────

test('isLikelyBotSubmission: befuellter Honeypot firmaHidden', () => {
  assert.equal(isLikelyBotSubmission({ firmaHidden: 'Spam GmbH', websiteHidden: '', elapsedMs: 5000 }), true)
})

test('isLikelyBotSubmission: befuellter Honeypot websiteHidden', () => {
  assert.equal(isLikelyBotSubmission({ firmaHidden: '', websiteHidden: 'http://spam.example', elapsedMs: 5000 }), true)
})

test('isLikelyBotSubmission: zu schneller Submit (< 3s)', () => {
  assert.equal(isLikelyBotSubmission({ firmaHidden: '', websiteHidden: '', elapsedMs: 500 }), true)
})

test('isLikelyBotSubmission: legitimer, langsamer Submit ohne Honeypot', () => {
  assert.equal(isLikelyBotSubmission({ firmaHidden: '', websiteHidden: '', elapsedMs: 5000 }), false)
})

// ── parseAnfrageSubmission: End-to-End der reinen Validierung ───────────

test('parseAnfrageSubmission: gueltiger Payload wird akzeptiert', () => {
  const result = parseAnfrageSubmission(validBase())
  assert.equal(result.ok, true)
  if (result.ok) {
    assert.equal(result.data.vorname, 'Anna')
    assert.equal(result.data.bandSlugs.length, 1)
  }
})

test('parseAnfrageSubmission: Bot-Fall liefert reason=bot (HTTP 400, keine stille Erfolgsmeldung)', () => {
  const result = parseAnfrageSubmission(validBase({ firmaHidden: 'Spam' }))
  assert.equal(result.ok, false)
  if (!result.ok) assert.equal(result.reason, 'bot')
})

test('parseAnfrageSubmission: fehlendes Pflichtfeld (Vorname) wird abgelehnt', () => {
  const result = parseAnfrageSubmission(validBase({ vorname: '' }))
  assert.equal(result.ok, false)
  if (!result.ok) assert.equal(result.reason, 'validation')
})

test('parseAnfrageSubmission: ungueltige E-Mail wird abgelehnt', () => {
  const result = parseAnfrageSubmission(validBase({ email: 'keine-email' }))
  assert.equal(result.ok, false)
})

test('parseAnfrageSubmission: zu lange Eingabe (Nachricht) wird abgelehnt', () => {
  const result = parseAnfrageSubmission(validBase({ nachricht: 'x'.repeat(3001) }))
  assert.equal(result.ok, false)
})

test('parseAnfrageSubmission: CR/LF-Injection im Namen wird abgelehnt', () => {
  const result = parseAnfrageSubmission(validBase({ vorname: 'Anna\r\nBcc: boese@example.com' }))
  assert.equal(result.ok, false)
})

test('parseAnfrageSubmission: fehlender Datenschutz-Consent wird abgelehnt', () => {
  const result = parseAnfrageSubmission(validBase({ datenschutz: false }))
  assert.equal(result.ok, false)
})

test('parseAnfrageSubmission: fehlender/ungueltiger Idempotency-Key wird abgelehnt', () => {
  const result = parseAnfrageSubmission(validBase({ idempotencyKey: '' }))
  assert.equal(result.ok, false)
})

test('parseAnfrageSubmission: mehr als 8 Bands werden abgelehnt', () => {
  const result = parseAnfrageSubmission(validBase({ bandSlugs: Array.from({ length: 9 }, (_, i) => `band-${i}`) }))
  assert.equal(result.ok, false)
})

test('parseAnfrageSubmission: leere optionale Felder werden zu null normalisiert', () => {
  const result = parseAnfrageSubmission(validBase({ nachname: '', telefon: '', anlass: '' }))
  assert.equal(result.ok, true)
  if (result.ok) {
    assert.equal(result.data.nachname, null)
    assert.equal(result.data.telefon, null)
    assert.equal(result.data.anlass, null)
  }
})

// ── elapsedMs: nur eine endliche Zahl ab 0 ist gueltig ───────────────────

test('parseElapsedMs: gueltig nur endliche Zahl >= 0', () => {
  assert.equal(parseElapsedMs(0), 0)
  assert.equal(parseElapsedMs(4321.5), 4321.5)
  for (const bad of ['100', 'abc', NaN, -1, Infinity, -Infinity, null, undefined, {}, [], true]) {
    assert.equal(parseElapsedMs(bad), null)
  }
})

test('detectBotSuspicion: Honeypot immer aktiv, Zeitpruefung nur mit gueltigem elapsedMs', () => {
  assert.deepEqual(detectBotSuspicion({ firmaHidden: 'x', websiteHidden: '', elapsedMs: undefined }), { cause: 'honeypot', field: 'firma_hidden', elapsedMs: null })
  assert.deepEqual(detectBotSuspicion({ firmaHidden: '', websiteHidden: 'x', elapsedMs: 9000 }), { cause: 'honeypot', field: 'website_hidden', elapsedMs: 9000 })
  assert.deepEqual(detectBotSuspicion({ firmaHidden: '', websiteHidden: '', elapsedMs: 2999 }), { cause: 'too_fast', field: null, elapsedMs: 2999 })
  assert.equal(detectBotSuspicion({ firmaHidden: '', websiteHidden: '', elapsedMs: 3000 }), null)
  for (const bad of [undefined, null, '100', NaN, -5]) {
    assert.equal(detectBotSuspicion({ firmaHidden: '', websiteHidden: '', elapsedMs: bad }), null)
  }
})

test('parseAnfrageSubmission: alter Tab (nur openedAt, auch in der Zukunft) wird normal verarbeitet', () => {
  const body = validBase({ openedAt: Date.now() + 3_600_000 }) as Record<string, unknown>
  delete body.elapsedMs
  assert.equal(parseAnfrageSubmission(body).ok, true)
})

test('parseAnfrageSubmission: zu schnell liefert Verdachtsfall mit Dauer', () => {
  const result = parseAnfrageSubmission(validBase({ elapsedMs: 200 }))
  assert.deepEqual(result, { ok: false, reason: 'bot', suspicion: { cause: 'too_fast', field: null, elapsedMs: 200 } })
})

test('BOT_SUSPECT_MESSAGES: feste Texte', () => {
  assert.equal(BOT_SUSPECT_MESSAGES.too_fast, 'Einen kleinen Moment noch, dann kannst du es erneut absenden.')
  assert.equal(
    BOT_SUSPECT_MESSAGES.honeypot,
    'Das Formular konnte nicht gesendet werden. Bitte versuche es noch einmal oder schreib direkt an alexander@proudleut.com.'
  )
})

// ── Kontaktformular: Strukturtest (Route ohne Service, daher Quelltext) ──

test('Kontakt: Route nutzt elapsedMs/Verdachtsantwort 400 mit Logzeile, kein stilles ok mehr', () => {
  const route = readFileSync(new URL('../../app/api/kontakt/route.ts', import.meta.url), 'utf8')
  assert.match(route, /detectBotSuspicion\(/)
  assert.match(route, /elapsedMs: p\.elapsedMs/)
  assert.match(route, /\[bot_suspect\]/)
  assert.match(route, /form: 'kontakt'/)
  assert.match(route, /BOT_SUSPECT_MESSAGES\[suspicion\.cause\][^\n]*status: 400/)
  assert.doesNotMatch(route, /openedAt/)
})

test('Kontakt: Formular misst per performance.now(), sperrt unter 3 s und sendet elapsedMs', () => {
  const form = readFileSync(new URL('../../components/kontakt/KontaktFormular.tsx', import.meta.url), 'utf8')
  assert.match(form, /performance\.now\(\)/)
  assert.match(form, /elapsedMs < 3000/)
  assert.match(form, /\n\s+elapsedMs,\r?\n/)
  assert.doesNotMatch(form, /Date\.now\(\)/)
})
