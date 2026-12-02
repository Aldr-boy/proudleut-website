import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import {
  THEME_PAGES,
  getBandartThemeLinks,
  getPublishedThemePages,
  getPublishedThemePagesForOccasion,
  getThemePagesForBand,
  getThemeSuggestions,
  isThemePageVisible,
  type ThemePageDef,
} from './themePages.ts'
import { resolveBandartThemeLink } from '../bands/bandartThemeLink.ts'
import { festzeltBayernGroups, FESTZELT_BAYERN_MIN_BANDS } from './festzeltBayern.ts'
import { hochzeitOberpfalzGroups, HOCHZEIT_OBERPFALZ_MIN_BANDS } from './hochzeitOberpfalz.ts'
import { volksmusikGroups, VOLKSMUSIK_MIN_BANDS } from './volksmusik.ts'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const read = (...p: string[]) => readFileSync(path.join(root, ...p), 'utf8')

const slugsOf = (groups: { bands: { slug: string }[] }[]) => [...new Set(groups.flatMap((g) => g.bands.map((b) => b.slug)))]
const festzeltSlugs = slugsOf(festzeltBayernGroups)
const hochzeitSlugs = slugsOf(hochzeitOberpfalzGroups)
const volksmusikSlugs = slugsOf(volksmusikGroups)
const ALL = new Set([...festzeltSlugs, ...hochzeitSlugs, ...volksmusikSlugs])

// ---------------------------------------------------------------- Konfiguration

test('Seitentyp und Anlass sind getrennt, alle drei Seiten sind live', () => {
  const byKey = new Map(THEME_PAGES.map((t) => [t.key, t]))
  assert.equal(byKey.get('hochzeit-oberpfalz')?.pageType, 'anlass-region')
  assert.equal(byKey.get('hochzeit-oberpfalz')?.occasionSlug, 'hochzeit')
  assert.equal(byKey.get('festzelt-bayern')?.pageType, 'anlass-region')
  assert.equal(byKey.get('festzelt-bayern')?.occasionSlug, 'festzelt')
  assert.equal(byKey.get('volksmusik')?.pageType, 'bandart')
  assert.equal(byKey.get('volksmusik')?.occasionSlug, undefined)
  assert.ok(THEME_PAGES.every((t) => t.live === true))
  // jede Seite hat eine Karte mit Bild, Alt-Text und Kurztext
  for (const t of THEME_PAGES) {
    assert.ok(t.card.imageSrc.startsWith('/images/'), t.key)
    assert.ok(t.card.imageAlt.length > 0, t.key)
    assert.ok(t.card.text.length > 0, t.key)
  }
  // Festzelt-Karte: kleinere lokale Kopie, nicht das 6-MB-Original
  assert.equal(
    THEME_PAGES.find((t) => t.key === 'festzelt-bayern')!.card.imageSrc,
    '/images/veranstaltung/festzelt-gruendungsfest-wappersdorf-karte.webp',
  )
})

test('Mindestzahlen bleiben unveraendert', () => {
  assert.equal(FESTZELT_BAYERN_MIN_BANDS, 3)
  assert.equal(HOCHZEIT_OBERPFALZ_MIN_BANDS, 3)
  assert.equal(VOLKSMUSIK_MIN_BANDS, 3)
})

// ---------------------------------------------------------------- Pills

test('Regions-Pills: bestehende Ziele und Beschriftungen, Volksmusik hat keine Pill', () => {
  assert.deepEqual(
    getPublishedThemePagesForOccasion('hochzeit', ALL).map((t) => [t.path, t.regionLabel]),
    [['/veranstaltung/hochzeit/oberpfalz', 'Oberpfalz']],
  )
  assert.deepEqual(
    getPublishedThemePagesForOccasion('festzelt', ALL).map((t) => [t.path, t.regionLabel]),
    [['/veranstaltung/festzelt/bayern', 'Bayern']],
  )
  for (const occasion of ['volksmusik', 'geburtstag', 'weihnachtsfeier']) {
    assert.deepEqual(getPublishedThemePagesForOccasion(occasion, ALL), [])
  }
})

// ---------------------------------------------------------------- Empfehlungen

test('Empfehlungen in der hinterlegten Reihenfolge', () => {
  assert.deepEqual(getThemeSuggestions('festzelt-bayern', ALL).map((t) => t.path), ['/volksmusik'])
  assert.deepEqual(getThemeSuggestions('hochzeit-oberpfalz', ALL).map((t) => t.path), ['/volksmusik'])
  assert.deepEqual(getThemeSuggestions('volksmusik', ALL).map((t) => t.path), [
    '/veranstaltung/festzelt/bayern',
    '/veranstaltung/hochzeit/oberpfalz',
  ])
})

test('Empfehlungen: nur sichtbare Ziele, nie die Seite selbst, ohne Ziel kein Block', () => {
  // nur Festzelt aktiv: Volksmusik zeigt nur Festzelt, Hochzeit entfaellt
  const onlyFestzelt = new Set(festzeltSlugs.filter((s) => !volksmusikSlugs.includes(s) && !hochzeitSlugs.includes(s)))
  assert.ok(onlyFestzelt.size >= FESTZELT_BAYERN_MIN_BANDS)
  assert.deepEqual(getThemeSuggestions('volksmusik', onlyFestzelt).map((t) => t.key), ['festzelt-bayern'])
  // nichts aktiv: keine Karte
  assert.deepEqual(getThemeSuggestions('volksmusik', new Set()), [])
  assert.deepEqual(getThemeSuggestions('festzelt-bayern', new Set()), [])
  // unbekannter Schluessel
  assert.deepEqual(getThemeSuggestions('gibt-es-nicht' as never, ALL), [])
})

// ---------------------------------------------------------------- Links auf /bands

test('Bandart-Link: nur Volksmusik, mit Linktext und Ziel', () => {
  assert.deepEqual(getBandartThemeLinks(ALL), [
    { bandtyp: 'Volksmusik', href: '/volksmusik', label: 'Volksmusik in Bayern' },
  ])
  assert.deepEqual(getBandartThemeLinks(new Set()), [])
})

test('Bandart-Link: Auswahl im Finder, URL-Aufruf und Reiter ergeben denselben Link', () => {
  const links = getBandartThemeLinks(ALL)
  // Auswahl im Finder: selectedBandtyp = band.category ("Volksmusik")
  const fromFinder = resolveBandartThemeLink('Volksmusik', links)
  // direkter URL-Aufruf ?bandtyp=volksmusik wird vom Finder auf band.category abgebildet,
  // und auch ein roher Kleinschreib-Wert trifft denselben Link
  const fromUrl = resolveBandartThemeLink('volksmusik', links)
  // Inspirationsreiter: Reitername = primaere Bandart
  const fromTab = resolveBandartThemeLink('Volksmusik', links)
  assert.equal(fromFinder?.href, '/volksmusik')
  assert.deepEqual(fromUrl, fromFinder)
  assert.deepEqual(fromTab, fromFinder)
  // andere Bandart, kein Filter, keine Links: nichts
  assert.equal(resolveBandartThemeLink('Partyband', links), null)
  assert.equal(resolveBandartThemeLink(null, links), null)
  assert.equal(resolveBandartThemeLink('Volksmusik', []), null)
  assert.equal(resolveBandartThemeLink('Volksmusik', undefined), null)
})

test('Finder und Inspirationsreiter binden den Link ein (Quelltext-Struktur)', () => {
  const explorer = read('components', 'bands', 'BandExplorer.tsx')
  assert.match(explorer, /bandartLinks\?: BandartThemeLink\[\]/)
  assert.match(explorer, /resolveBandartThemeLink\(selectedBandtyp, bandartLinks\)/)
  // Link steht VOR der Ergebniszeile (Zaehler + Reset)
  const linkIdx = explorer.indexOf('{bandartThemeLink && <BandartThemePill')
  const rowIdx = explorer.indexOf('Zähler + Reset:')
  assert.ok(linkIdx > 0 && rowIdx > linkIdx)
  // Filterlogik unveraendert: Panel setzt weiter den Filter ueber buildFilterUrl({ bandtyp })
  assert.match(explorer, /buildFilterUrl\(\{ bandtyp: next \}\)/)

  const insp = read('components', 'bands', 'BandInspirationen.tsx')
  assert.match(insp, /resolveBandartThemeLink\(g\.label, bandartLinks\)/)
  // Link steht im Panel des Reiters (nur im aktiven Reiter sichtbar)
  assert.ok(insp.indexOf('hidden={active !== i}') < insp.indexOf('<BandartThemePill'))

  // Darstellung: Pill im Stil der Regions-Pills, Finder mit Ueberschrift, Reiter ohne
  assert.match(explorer, /<BandartThemePill link=\{bandartThemeLink\} className="mb-6" \/>/)
  assert.match(insp, /<BandartThemePill link=\{themeLink\} showHeading=\{false\} className="mb-6" \/>/)
  const pill = read('components', 'bands', 'BandartThemePill.tsx')
  assert.match(pill, /Mehr zum Thema/)
  assert.match(pill, /text-xs font-semibold uppercase tracking-wider text-pl-text-muted/)
  assert.match(pill, /rounded-full bg-pl-elevated border border-pl-soft/)
  assert.match(pill, /\{link\.label\}\s*<span aria-hidden="true">→<\/span>/)
  assert.match(pill, /showHeading = true/)
  // dieselben Pill-Klassen wie die Regions-Pills auf den Anlassseiten
  const slugPage = read('app', 'veranstaltung', '[slug]', 'page.tsx')
  for (const cls of ['inline-flex min-h-11 items-center gap-2 px-5 rounded-full bg-pl-elevated border border-pl-soft', 'text-sm font-semibold text-pl-text hover:border-pl-accent hover:text-pl-accent']) {
    assert.ok(pill.includes(cls) && slugPage.includes(cls), cls)
  }

  const bands = read('app', 'bands', 'page.tsx')
  assert.match(bands, /getBandartThemeLinks\(new Set\(activeBands\.map/)
  assert.match(bands, /<BandExplorer[^>]*bandartLinks=\{bandartLinks\}/)
  assert.match(bands, /<BandInspirationen groups=\{groups\} bandartLinks=\{bandartLinks\} \/>/)
})

// ---------------------------------------------------------------- Seiten

test('Die drei Themenseiten binden "Passt auch dazu" am Seitenende ein', () => {
  for (const [file, key] of [
    [['app', 'veranstaltung', 'hochzeit', 'oberpfalz', 'page.tsx'], 'hochzeit-oberpfalz'],
    [['app', 'veranstaltung', 'festzelt', 'bayern', 'page.tsx'], 'festzelt-bayern'],
    [['app', 'volksmusik', 'page.tsx'], 'volksmusik'],
  ] as const) {
    const src = read(...file)
    assert.match(src, /import ThemeRecommendations from '@\/components\/ThemeRecommendations'/, key)
    assert.match(src, new RegExp(`getThemeSuggestions\\('${key}', activeSlugsOf\\(rows\\)\\)`), key)
    assert.match(src, /<ThemeRecommendations items=\{suggestions\} \/>\s*<\/>/, key)
  }
  // handgeschriebene Textlinks bleiben: Festzelt-Link im Volksmusik-Text
  assert.match(read('lib', 'content', 'volksmusik.ts'), /href: FESTZELT_LINK/)
})

test('Komponente: Karten als Links, ohne Karte entfaellt der Block', () => {
  const src = read('components', 'ThemeRecommendations.tsx')
  assert.match(src, /if \(items\.length === 0\) return null;/)
  assert.match(src, /Passt auch dazu/)
  assert.match(src, /href=\{item\.path\}/)
  assert.ok(!/['"]use client['"]/.test(src))
})

// ---------------------------------------------------------------- Sichtbarkeit zentral

// Testseiten je Seitentyp. Die Bands der Auswahl liegen in `listedSlugs`.
const LISTED = ['band-a', 'band-b', 'band-c']
const ACTIVE = new Set([...LISTED, 'andere-band'])

function fake(overrides: Partial<ThemePageDef> & Pick<ThemePageDef, 'key' | 'pageType'>): ThemePageDef {
  return {
    path: `/test/${overrides.key}`,
    occasionLabel: 'Test',
    title: `Titel ${overrides.key}`,
    card: { imageSrc: '/images/x.webp', imageAlt: 'x', text: 'x' },
    live: true,
    published: (active) => LISTED.filter((s) => active.has(s)).length >= 3,
    listedSlugs: new Set(LISTED),
    suggests: [],
    ...overrides,
  } as ThemePageDef
}

// Quellseite, die nur auf die jeweilige Testseite empfiehlt
const source = (target: ThemePageDef['key']) => fake({ key: 'festzelt-bayern', pageType: 'anlass-region', occasionSlug: 'festzelt', regionLabel: 'Q', suggests: [target], path: '/test/source' })

const cases: { name: string; pageType: ThemePageDef['pageType']; extra: Partial<ThemePageDef> }[] = [
  { name: 'anlass-region', pageType: 'anlass-region', extra: { occasionSlug: 'hochzeit', regionLabel: 'Testregion' } },
  { name: 'bandart', pageType: 'bandart', extra: { bandart: { bandtyp: 'Testart', linkLabel: 'Testart entdecken →' } } },
]

for (const c of cases) {
  const hiddenEverywhere = (page: ThemePageDef, label: string) => {
    const src = source('volksmusik')
    const pages = [src, { ...page, key: 'volksmusik' as const }]
    // Bandprofil-Block
    assert.deepEqual(getThemePagesForBand('band-a', ACTIVE, pages).filter((t) => t.path === page.path), [], `${label}: Bandprofil`)
    // Regions-Pills
    assert.deepEqual(getPublishedThemePagesForOccasion('hochzeit', ACTIVE, pages).filter((t) => t.path === page.path), [], `${label}: Pills`)
    // Passt auch dazu
    assert.deepEqual(getThemeSuggestions('festzelt-bayern', ACTIVE, pages), [], `${label}: Passt auch dazu`)
    // Links auf /bands (Finder und Inspirationsreiter nutzen dieselbe Liste)
    assert.deepEqual(getBandartThemeLinks(ACTIVE, pages), [], `${label}: Links auf /bands`)
    // Sitemap
    assert.ok(!getPublishedThemePages(ACTIVE, pages).some((t) => t.path === page.path), `${label}: Sitemap`)
  }

  test(`${c.name}: sichtbar bei live und erfuellter Mindestzahl (Kontrollfall)`, () => {
    const page = fake({ key: 'volksmusik', pageType: c.pageType, ...c.extra })
    const pages = [source('volksmusik'), page]
    assert.equal(isThemePageVisible(page, ACTIVE), true)
    assert.equal(getThemePagesForBand('band-a', ACTIVE, pages).some((t) => t.path === page.path), true)
    assert.equal(getThemeSuggestions('festzelt-bayern', ACTIVE, pages).length, 1)
    assert.ok(getPublishedThemePages(ACTIVE, pages).some((t) => t.path === page.path))
    if (c.pageType === 'anlass-region') {
      assert.equal(getPublishedThemePagesForOccasion('hochzeit', ACTIVE, pages).length, 1)
      assert.deepEqual(getBandartThemeLinks(ACTIVE, pages), [])
    } else {
      assert.deepEqual(getBandartThemeLinks(ACTIVE, pages), [
        { bandtyp: 'Testart', href: page.path, label: 'Testart entdecken →' },
      ])
      assert.deepEqual(getPublishedThemePagesForOccasion('hochzeit', ACTIVE, pages), [])
    }
  })

  test(`${c.name}: live:false trotz erfuelltem published bleibt ueberall ausgeblendet`, () => {
    const page = fake({ key: 'volksmusik', pageType: c.pageType, live: false, ...c.extra })
    assert.equal(page.published(ACTIVE), true)
    assert.equal(isThemePageVisible(page, ACTIVE), false)
    hiddenEverywhere(page, `${c.name}/live:false`)
  })

  test(`${c.name}: live:true bei unterschrittener Mindestzahl bleibt ueberall ausgeblendet`, () => {
    const page = fake({ key: 'volksmusik', pageType: c.pageType, live: true, ...c.extra })
    const fewActive = new Set(['band-a', 'band-b', 'andere-band'])
    assert.equal(page.live, true)
    assert.equal(page.published(fewActive), false)
    assert.equal(isThemePageVisible(page, fewActive), false)
    const src = source('volksmusik')
    const pages = [src, { ...page, key: 'volksmusik' as const }]
    assert.deepEqual(getThemePagesForBand('band-a', fewActive, pages).filter((t) => t.path === page.path), [])
    assert.deepEqual(getPublishedThemePagesForOccasion('hochzeit', fewActive, pages).filter((t) => t.path === page.path), [])
    assert.deepEqual(getThemeSuggestions('festzelt-bayern', fewActive, pages), [])
    assert.deepEqual(getBandartThemeLinks(fewActive, pages), [])
    assert.ok(!getPublishedThemePages(fewActive, pages).some((t) => t.path === page.path))
  })
}

test('Sitemap und Verweise nutzen dieselbe Pruefung (keine zweite Mindestzahl-Logik in der Sitemap)', () => {
  const sitemap = read('app', 'sitemap.ts')
  assert.match(sitemap, /getPublishedThemePages\(activeSlugs\)/)
  assert.ok(!/MIN_BANDS/.test(sitemap))
  assert.ok(!/countFestzeltBayernBands|countHochzeitOberpfalzBands|countVolksmusikBands/.test(sitemap))
  // Pruefung lebt an einer Stelle
  const tp = read('lib', 'content', 'themePages.ts')
  assert.equal((tp.match(/page\.live && page\.published/g) ?? []).length, 1)
})
