// Link von einer Bandart (Finder-Feld "Bandtyp", Reiter "Inspirationen fuer
// dein Event") auf die zugehoerige Themenseite, z. B. "Volksmusik" ->
// /volksmusik. Die Liste kommt serverseitig aus lib/content/themePages.ts
// (getBandartThemeLinks) und enthaelt nur sichtbare Ziele (live + veroeffentlicht);
// hier wird nur noch zugeordnet. Bewusst eigene, kleine Datei ohne Seiteninhalt,
// damit sie ohne Content-Dateien in Client-Komponenten eingebunden werden kann.

export type BandartThemeLink = {
  // Name der Bandart wie in band.category / als Reitername, z. B. "Volksmusik".
  bandtyp: string
  href: string
  label: string
}

// Gleiche Schreibweisen-Regel wie der Finder bei ?bandtyp=: Gross-/Kleinschreibung
// egal. Ein Klick im Finder, ein direkter URL-Aufruf (?bandtyp=volksmusik) und der
// Inspirationsreiter ergeben dadurch denselben Treffer.
export function resolveBandartThemeLink(
  bandtyp: string | null | undefined,
  links: readonly BandartThemeLink[] | undefined,
): BandartThemeLink | null {
  if (!bandtyp || !links) return null
  const wanted = bandtyp.trim().toLowerCase()
  return links.find((l) => l.bandtyp.toLowerCase() === wanted) ?? null
}
