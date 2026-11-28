import type { Band, BandLocation } from '@/lib/types/band';

export function formatLocation(location: BandLocation | undefined): string {
  if (!location?.city) return '';
  // Bei kreisfreien Staedten ist der Landkreis-Wert (z. B. "Kreisfreie Stadt
  // München") gegenueber dem Ort redundant und entfaellt in der Anzeige.
  if (location.district?.startsWith('Kreisfreie Stadt')) return location.city;
  const region = location.district || location.administrativeRegion || location.state;
  return region ? `${location.city} · ${region}` : location.city;
}

type PublicLocationBand = Pick<Band, 'location' | 'displayLocation'>;

// Kurzer oeffentlicher Ort (Seitentitel, Bandkarten): bei gesetztem
// displayLocation dieser Wert, sonst die Stadt.
export function publicCity(band: PublicLocationBand): string | undefined {
  return band.displayLocation?.trim() || band.location?.city?.trim() || undefined;
}

// Herkunftszeile (Profilkopf, Faktenleiste, Link-Vorschau): bei gesetztem
// displayLocation "Anzeige · Bundesland", sonst unveraendert formatLocation.
export function formatPublicLocation(band: PublicLocationBand): string {
  const label = band.displayLocation?.trim();
  if (!label) return formatLocation(band.location);
  const state = band.location?.state?.trim();
  return state ? `${label} · ${state}` : label;
}
