import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import {
  VOLKSMUSIK_MIN_BANDS,
  VOLKSMUSIK_PATH,
  buildVolksmusikJsonLd,
  countVolksmusikBands,
  resolveVolksmusikGroups,
  uniqueVolksmusikSlugs,
  volksmusikGroups,
  volksmusikMeta,
  volksmusikSections,
  volksmusikFaq,
} from './volksmusik.ts'
import { getPublishedThemePages, getPublishedThemePagesForOccasion, getThemePagesForBand } from './themePages.ts'

const allSlugs = new Set(volksmusikGroups.flatMap((g) => g.bands.map((b) => b.slug)))
const slugsOf = (id: string) => volksmusikGroups.find((g) => g.id === id)!.bands.map((b) => b.slug)

test('Auswahl und Reihenfolge je Abschnitt wie vorgegeben, ohne Bayrisch Blau', () => {
  assert.deepEqual(slugsOf('hoagascht'), [
    'duanix-musi', 'tegernseer-tanzlmusi', 'broeslschmarrn-duo', 'urner-musi', 'gaudinockerl',
  ])
  assert.deepEqual(slugsOf('volkstanz'), [
    'tegernseer-tanzlmusi', 'ruescherl-muse', 'urner-musi', 'kapelle-quetschnblech',
  ])
  assert.deepEqual(slugsOf('wirtshaus-zoigl'), [
    'hulzstoussboum', 'ruescherl-muse', 'broeslschmarrn-duo', 'duanix-musi',
  ])
  assert.ok(!allSlugs.has('bayrisch-blau'))
  // Kirwa/Festzelt: keine Karten
  assert.equal(volksmusikGroups.some((g) => g.id === 'kirwa-festzelt'), false)
})

test('8 Gruppen auf 13 Karten: eine Gruppe in zwei Abschnitten zaehlt nur einmal', () => {
  const resolved = resolveVolksmusikGroups(allSlugs)
  assert.equal(resolved.reduce((n, g) => n + g.bands.length, 0), 13)
  assert.equal(allSlugs.size, 8)
  assert.equal(countVolksmusikBands(resolved), 8)
  assert.equal(uniqueVolksmusikSlugs(resolved).length, 8)
  // Nur Tegernseer (in zwei Abschnitten) aktiv: 2 Karten, aber 1 Band
  const one = resolveVolksmusikGroups(new Set(['tegernseer-tanzlmusi']))
  assert.equal(one.reduce((n, g) => n + g.bands.length, 0), 2)
  assert.equal(countVolksmusikBands(one), 1)
})

test('inaktive Bands entfallen, Reihenfolge bleibt, leere Abschnitte entfallen', () => {
  const resolved = resolveVolksmusikGroups(new Set(['urner-musi', 'duanix-musi']))
  assert.deepEqual(resolved.map((g) => g.id), ['hoagascht', 'volkstanz', 'wirtshaus-zoigl'])
  assert.deepEqual(resolved[0].bands.map((b) => b.slug), ['duanix-musi', 'urner-musi'])
  assert.deepEqual(resolveVolksmusikGroups(new Set(['hulzstoussboum'])).map((g) => g.id), ['wirtshaus-zoigl'])
  assert.deepEqual(resolveVolksmusikGroups(new Set()), [])
})

test('Themenseite erscheint erst ab der Mindestzahl eindeutiger aktiver Bands', () => {
  // zwei Gruppen mit zusammen 4 Karten sind noch keine veroeffentlichte Seite
  const two = new Set(['tegernseer-tanzlmusi', 'urner-musi'])
  assert.ok(VOLKSMUSIK_MIN_BANDS > 2)
  assert.deepEqual(getPublishedThemePages(two), [])
  const atMin = new Set([...allSlugs].slice(0, VOLKSMUSIK_MIN_BANDS))
  assert.deepEqual(getPublishedThemePages(atMin).map((t) => t.path), [VOLKSMUSIK_PATH])
})

test('alle 8 Bandseiten verlinken auf /volksmusik, andere Bands und inaktive nicht', () => {
  for (const slug of allSlugs) {
    const links = getThemePagesForBand(slug, allSlugs)
    assert.ok(links.some((t) => t.path === '/volksmusik' && t.occasionLabel === 'Volksmusik'), slug)
  }
  assert.deepEqual(getThemePagesForBand('unbekannte-band', new Set([...allSlugs, 'unbekannte-band'])), [])
  assert.deepEqual(getThemePagesForBand('urner-musi', new Set(['urner-musi'])), [])
})

test('keine Pills auf Anlassseiten: Volksmusik ist kein Anlass', () => {
  for (const occasion of ['hochzeit', 'festzelt', 'geburtstag', 'weihnachtsfeier']) {
    assert.ok(!getPublishedThemePagesForOccasion(occasion, allSlugs).some((t) => t.path === '/volksmusik'))
  }
})

test('Meta wörtlich aus der V7, canonical /volksmusik', () => {
  assert.equal(volksmusikMeta.title, 'Traditionelle Volksmusik buchen in Bayern – Wirtshausmusi & mehr | proudleut')
  assert.equal(
    volksmusikMeta.description,
    'Volksmusik aus Bayern für Wirtshaus, Biergarten, Hoagascht, Volkstanz, Zoigl, Kirwa, Fahnenweihe und Hochzeit – direkt bei der Gruppe anfragen.',
  )
  assert.equal(volksmusikMeta.canonical, 'https://www.proudleut.com/volksmusik')
})

test('Links der V7: Festzeltbands, Hochzeitsseite, Partybands, boarisch-tanzen.de extern', () => {
  const links = [
    ...volksmusikSections.flatMap((s) => s.paragraphs.flat()),
    ...volksmusikFaq.items.flatMap((f) => f.answer),
  ].filter((p): p is { text: string; href?: string; external?: boolean } => typeof p !== 'string')
  const byText = new Map(links.map((l) => [l.text, l]))
  assert.equal(byText.get('Festzeltbands')?.href, '/veranstaltung/festzelt/bayern')
  assert.equal(byText.get('Hochzeitsseite')?.href, '/veranstaltung/hochzeit')
  assert.equal(byText.get('bayerischen Partybands')?.href, '/bands?bandtyp=Bayrische%20Partyband')
  assert.equal(byText.get('boarisch-tanzen.de')?.href, 'https://boarisch-tanzen.de')
  assert.equal(byText.get('boarisch-tanzen.de')?.external, true)
})

test('Kirwa-Satz: neuer Wortlaut, keine "Kirwa-Seite" mehr, Festzeltbands verlinkt', () => {
  const kirwa = volksmusikSections.find((s) => s.id === 'kirwa-festzelt')!
  const text = kirwa.paragraphs.flat().map((p) => (typeof p === 'string' ? p : p.text)).join('')
  assert.ok(text.includes('Passende Kapellen findet ihr bei unseren Festzeltbands.'))
  const all = [
    ...volksmusikSections.flatMap((s) => s.paragraphs.flat()),
    ...volksmusikFaq.items.flatMap((f) => f.answer),
  ].map((p) => (typeof p === 'string' ? p : p.text)).join(' ')
  assert.ok(!all.includes('Kirwa-Seite'))
  const link = kirwa.paragraphs.flat().find((p) => typeof p !== 'string' && p.text === 'Festzeltbands')
  assert.equal(typeof link !== 'string' && link?.href, '/veranstaltung/festzelt/bayern')
})

test('Umsetzungsnotizen und Scouting-Kandidaten stehen nicht im Seiteninhalt', () => {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
  const src =
    readFileSync(path.join(root, 'lib', 'content', 'volksmusik.ts'), 'utf8') +
    readFileSync(path.join(root, 'app', 'volksmusik', 'page.tsx'), 'utf8')
  for (const forbidden of ['Notizen für die Umsetzung', 'Ochsentreiber', 'Dellnhauser', 'Boazn Briada', 'Profil-Pflege']) {
    assert.ok(!src.includes(forbidden), forbidden)
  }
})

test('JSON-LD: CollectionPage mit ItemList, jede Band einmal', () => {
  const ld = buildVolksmusikJsonLd([
    { slug: 'duanix-musi', name: 'Duanix Musi' },
    { slug: 'urner-musi', name: 'Urner Musi' },
  ])
  assert.equal(ld['@type'], 'CollectionPage')
  assert.equal(ld.url, 'https://www.proudleut.com/volksmusik')
  assert.equal(ld.mainEntity['@type'], 'ItemList')
  assert.deepEqual(
    ld.mainEntity.itemListElement.map((e) => [e.position, e.url]),
    [[1, 'https://www.proudleut.com/band/duanix-musi'], [2, 'https://www.proudleut.com/band/urner-musi']],
  )
})

test('Seite und Sitemap binden /volksmusik ein (Server-Seite, Sitemap-Mindestzahl, Tracked-Link)', () => {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
  const page = readFileSync(path.join(root, 'app', 'volksmusik', 'page.tsx'), 'utf8')
  assert.ok(!/['"]use client['"]/.test(page))
  assert.match(page, /title: \{ absolute: title \}/)
  assert.match(page, /TrackedExternalLink/)
  assert.match(page, /application\/ld\+json/)
  const sitemap = readFileSync(path.join(root, 'app', 'sitemap.ts'), 'utf8')
  assert.match(sitemap, /volksmusikBands >= VOLKSMUSIK_MIN_BANDS \? \[VOLKSMUSIK_PATH\]/)
  const footer = readFileSync(path.join(root, 'components', 'Footer.tsx'), 'utf8')
  assert.ok(!/volksmusik/i.test(footer))
})
