// Gemeinsame Sicht auf die Themenseiten (Festzelt Bayern, Hochzeit Oberpfalz,
// Volksmusik) fuer interne Links: Pills auf Anlassseiten, Karten auf Bandseiten,
// Empfehlungskarten "Passt auch dazu", Links auf /bands und die Sitemap.
// Neue Themenseite = ein Eintrag in THEME_PAGES.
//
// Eine Themenseite ist SICHTBAR (wird verlinkt und steht in der Sitemap), wenn
//   1. `live` gesetzt ist (Freigabe zur Verlinkung, Route und Inhalt stehen) UND
//   2. `published(activeSlugs)` stimmt (Mindestzahl aktiver Bands der Auswahl).
// Darunter ist die Seite noindex. Diese eine Pruefung (isThemePageVisible) gilt
// fuer alle automatisch erzeugten Verweise und die Sitemap. Handgeschriebene
// Textlinks in den Seiteninhalten sind davon nicht betroffen.
//
// Seitentyp und Anlass sind getrennt:
//   - 'anlass-region': Region-Auswahl zu einem Anlass (hat occasionSlug und eine
//     Pill "Nach Region" auf der Anlassseite)
//   - 'bandart': Auswahl zu einer Bandart (hat kein occasionSlug, keine Pill,
//     dafuer `bandart` fuer die Links auf /bands)

import type { BandartThemeLink } from '../bands/bandartThemeLink.ts'
import {
  FESTZELT_BAYERN_MIN_BANDS,
  FESTZELT_BAYERN_PATH,
  countFestzeltBayernBands,
  festzeltBayernGroups,
  festzeltBayernHero,
  resolveFestzeltBayernGroups,
} from './festzeltBayern.ts'
import {
  HOCHZEIT_OBERPFALZ_MIN_BANDS,
  HOCHZEIT_OBERPFALZ_PATH,
  countHochzeitOberpfalzBands,
  hochzeitOberpfalzBlasmusik,
  hochzeitOberpfalzGroups,
  hochzeitOberpfalzHero,
  resolveHochzeitOberpfalzGroups,
} from './hochzeitOberpfalz.ts'
import {
  VOLKSMUSIK_MIN_BANDS,
  VOLKSMUSIK_PATH,
  countVolksmusikBands,
  resolveVolksmusikGroups,
  volksmusikGroups,
  volksmusikHero,
} from './volksmusik.ts'

export type ThemePageKey = 'hochzeit-oberpfalz' | 'festzelt-bayern' | 'volksmusik'
export type ThemePageType = 'anlass-region' | 'bandart'

// Bildkarte der Seite in "Passt auch dazu".
export type ThemePageCard = {
  imageSrc: string
  imageAlt: string
  text: string
}

export type ThemePageLink = {
  key: ThemePageKey
  path: string
  pageType: ThemePageType
  // Nur bei 'anlass-region': Anlass-Slug (Pill steht auf /veranstaltung/<occasionSlug>).
  occasionSlug?: 'hochzeit' | 'festzelt'
  // Kleine Zeile auf der Bandseiten-Karte.
  occasionLabel: string
  // Titel der Collection (Bandseiten-Karte, Titel der Empfehlungskarte).
  title: string
  // Nur bei 'anlass-region': Regionsname (Pill auf der Anlassseite).
  regionLabel?: string
  card: ThemePageCard
}

export type ThemePageDef = ThemePageLink & {
  // Freigabe zur Verlinkung (Route und Inhalt stehen).
  live: boolean
  published: (activeSlugs: ReadonlySet<string>) => boolean
  // Alle Bands, die die Themenseite (bei genug aktiven Bands) tatsaechlich zeigt.
  listedSlugs: ReadonlySet<string>
  // Gerichtete Empfehlungen ("Passt auch dazu") in dieser Reihenfolge; kein
  // Rueckverweis noetig.
  suggests: ThemePageKey[]
  // Nur bei 'bandart': Bandart und Linktext fuer /bands.
  bandart?: { bandtyp: string; linkLabel: string }
}

export const THEME_PAGES: ThemePageDef[] = [
  {
    key: 'hochzeit-oberpfalz',
    path: HOCHZEIT_OBERPFALZ_PATH,
    pageType: 'anlass-region',
    occasionSlug: 'hochzeit',
    occasionLabel: 'Hochzeit',
    title: 'Hochzeitsbands Oberpfalz',
    regionLabel: 'Oberpfalz',
    card: {
      imageSrc: hochzeitOberpfalzHero.imageSrc,
      imageAlt: hochzeitOberpfalzHero.imageAlt,
      text: 'Von der Trauung bis zum Tanz: Bands aus der Oberpfalz für eure Hochzeit.',
    },
    live: true,
    published: (active) =>
      countHochzeitOberpfalzBands(resolveHochzeitOberpfalzGroups(active)) >= HOCHZEIT_OBERPFALZ_MIN_BANDS,
    // Die Seite zeigt auch die Gruppe Blasmusik, sie zaehlt aber nicht fuer die Mindestzahl.
    listedSlugs: new Set(
      [...hochzeitOberpfalzGroups, hochzeitOberpfalzBlasmusik].flatMap((g) => g.bands.map((b) => b.slug)),
    ),
    suggests: ['volksmusik'],
  },
  {
    key: 'festzelt-bayern',
    path: FESTZELT_BAYERN_PATH,
    pageType: 'anlass-region',
    occasionSlug: 'festzelt',
    occasionLabel: 'Festzelt',
    title: 'Festzeltbands Bayern',
    regionLabel: 'Bayern',
    card: {
      // Kleinere lokale Kopie des Titelbilds (Original bleibt fuer den Seitenkopf).
      imageSrc: '/images/veranstaltung/festzelt-gruendungsfest-wappersdorf-karte.webp',
      imageAlt: festzeltBayernHero.imageAlt,
      text: 'Partybands, Volksmusik und Brass für Volksfest, Dult und Vereinsfest.',
    },
    live: true,
    published: (active) =>
      countFestzeltBayernBands(resolveFestzeltBayernGroups(active)) >= FESTZELT_BAYERN_MIN_BANDS,
    listedSlugs: new Set(festzeltBayernGroups.flatMap((g) => g.bands.map((b) => b.slug))),
    suggests: ['volksmusik'],
  },
  {
    key: 'volksmusik',
    path: VOLKSMUSIK_PATH,
    pageType: 'bandart',
    occasionLabel: 'Volksmusik',
    title: 'Volksmusik in Bayern',
    card: {
      imageSrc: volksmusikHero.imageSrc,
      imageAlt: volksmusikHero.imageAlt,
      text: 'Gruppen für Hoagascht, Volkstanz, Wirtshaus und Zoigl.',
    },
    live: true,
    // Gezaehlt werden eindeutige Bands (eine Gruppe in zwei Abschnitten zaehlt einmal).
    published: (active) => countVolksmusikBands(resolveVolksmusikGroups(active)) >= VOLKSMUSIK_MIN_BANDS,
    listedSlugs: new Set(volksmusikGroups.flatMap((g) => g.bands.map((b) => b.slug))),
    suggests: ['festzelt-bayern', 'hochzeit-oberpfalz'],
    bandart: { bandtyp: 'Volksmusik', linkLabel: 'Volksmusik in Bayern entdecken →' },
  },
]

// Die eine zentrale Sichtbarkeitspruefung (siehe Kopfkommentar).
export function isThemePageVisible(page: ThemePageDef, activeSlugs: ReadonlySet<string>): boolean {
  return page.live && page.published(activeSlugs)
}

function toLink({ key, path, pageType, occasionSlug, occasionLabel, title, regionLabel, card }: ThemePageDef): ThemePageLink {
  return { key, path, pageType, occasionSlug, occasionLabel, title, regionLabel, card }
}

// Sichtbare Themenseiten (auch Grundlage der Sitemap).
export function getPublishedThemePages(
  activeSlugs: ReadonlySet<string>,
  pages: readonly ThemePageDef[] = THEME_PAGES,
): ThemePageLink[] {
  return pages.filter((t) => isThemePageVisible(t, activeSlugs)).map(toLink)
}

// Sichtbare Themenseiten eines Anlasses (Pills "Nach Region").
export function getPublishedThemePagesForOccasion(
  occasionSlug: string,
  activeSlugs: ReadonlySet<string>,
  pages: readonly ThemePageDef[] = THEME_PAGES,
): ThemePageLink[] {
  return getPublishedThemePages(activeSlugs, pages).filter(
    (t) => t.pageType === 'anlass-region' && t.occasionSlug === occasionSlug,
  )
}

// Sichtbare Themenseiten, auf denen diese Band tatsaechlich aufgefuehrt
// ist (aktiv und in der Auswahl der Seite).
export function getThemePagesForBand(
  bandSlug: string,
  activeSlugs: ReadonlySet<string>,
  pages: readonly ThemePageDef[] = THEME_PAGES,
): ThemePageLink[] {
  if (!activeSlugs.has(bandSlug)) return []
  return pages.filter((t) => t.listedSlugs.has(bandSlug) && isThemePageVisible(t, activeSlugs)).map(toLink)
}

// Empfehlungskarten "Passt auch dazu" fuer eine Themenseite: nur sichtbare
// Ziele, in der hinterlegten Reihenfolge, nie die Seite selbst.
export function getThemeSuggestions(
  key: ThemePageKey,
  activeSlugs: ReadonlySet<string>,
  pages: readonly ThemePageDef[] = THEME_PAGES,
): ThemePageLink[] {
  const source = pages.find((t) => t.key === key)
  if (!source) return []
  return source.suggests
    .filter((k) => k !== key)
    .flatMap((k) => {
      const target = pages.find((t) => t.key === k)
      return target && isThemePageVisible(target, activeSlugs) ? [toLink(target)] : []
    })
}

// Links von einer Bandart auf ihre Themenseite (/bands: Finder-Feld "Bandtyp"
// und Reiter "Inspirationen fuer dein Event"). Nur sichtbare Ziele.
export function getBandartThemeLinks(
  activeSlugs: ReadonlySet<string>,
  pages: readonly ThemePageDef[] = THEME_PAGES,
): BandartThemeLink[] {
  return pages.flatMap((t) =>
    t.pageType === 'bandart' && t.bandart && isThemePageVisible(t, activeSlugs)
      ? [{ bandtyp: t.bandart.bandtyp, href: t.path, label: t.bandart.linkLabel }]
      : [],
  )
}
