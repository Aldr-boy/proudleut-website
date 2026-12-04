import type { ImageAsset } from './image';
import type { PublicPersonCredit } from '../people/normalizePerson';

export type BandLocation = {
  postalCode?: string;
  city?: string;
  district?: string;
  administrativeRegion?: string;
  state?: string;
  country?: string;
  latitude?: number;
  longitude?: number;
};

export type WeddingInfo = {
  bandSize?: string;
  constellation?: string;
  kidnappingBride?: boolean | null;
  feeRange?: string;
  moderation?: boolean | null;
  possiblePlaytimes?: string;
  weddingDescription?: string;
};

export type SocialLinks = {
  facebook?: string;
  instagram?: string;
  spotify?: string;
  youtube?: string;
};

// Rohe (ungefilterte) Kennzahl je Plattform fuer die Erweiterung "Mehr
// von [Band]" (Follower-/Abonnentenzahlen neben den bestehenden Links).
// Bewusst getrennt von SocialMediaStats (das bestehende, unabhaengige
// BandSocialIndex nutzt SocialMediaStats weiterhin unveraendert/ungefiltert
// -- diese Struktur hier traegt zusaetzlich das Pruefdatum und wird erst
// am Renderort ueber isFollowerCountVisible (lib/socialLinks/
// followerCountVisibility.ts) auf Sichtbarkeit geprueft, nicht bereits
// hier vorgefiltert).
export type SocialProfileMetric = {
  count: number | null;
  checkedAt: string | null;
};

export type SocialProfileMetrics = {
  instagram?: SocialProfileMetric;
  facebook?: SocialProfileMetric;
  youtube?: SocialProfileMetric;
};

// Spotify "Monatliche Hörer*innen" (rollierender 28-Tage-Wert) mit
// Erfassungsdatum. Bewusst getrennt von SocialProfileMetrics/
// SocialMediaStats: kein Follower-Wert, wird nie mit Follower-Zahlen
// verrechnet oder als Follower bezeichnet. Sichtbarkeit (12-Monats-Regel)
// wird erst am Renderort entschieden.
export type SpotifyMonthlyListeners = {
  count: number | null;
  asOf: string | null;
};

export type SocialMediaStats = {
  igFollowers?: number;
  igFollowing?: number;
  fbFollowers?: number;
  fbFollowing?: number;
  ytSubscribers?: number;
};

// description (ab V1.1): freie, optionale oeffentliche Unterzeile
// zusaetzlich zum strukturierten year -- year bleibt bewusst integer und
// wird nicht zu Freitext umgebaut. Siehe components/band/BandReferenceEvents.tsx
// fuer die Kombinationslogik der Unterzeile.
export type ReferenceEvent = {
  eventName: string;
  venue?: string;
  city?: string;
  year?: number;
  description?: string;
  // Veranstalter-O-Ton (optional; Block erst mit Zitat UND Name), siehe
  // lib/bands/referenceEventQuote.ts.
  quote?: ReferenceEventQuote;
  // 'hochzeit' = erscheint im Hochzeitsblock der Bandseite (falls vorhanden),
  // sonst 'sonstiges' (Standard).
  kind?: 'hochzeit' | 'sonstiges';
};

export type ReferenceEventQuote = {
  text: string;
  author: string;
  role?: string;
};

// Admin-spezifisches Pendant zu ReferenceEvent (Referenzverwaltung im
// Band-Admin, V1/V1.1): eigenes DB-nahes Modell mit id/sortOrder fuer CRUD,
// bewusst getrennt vom oeffentlichen View-Model oben (keine Vermischung).
// event_type_id, url, is_featured sind weiterhin nicht Teil des
// Admin-Formulars und daher hier nicht abgebildet -- Admin-Updates lassen
// sie ueber public.fn_reference_event_update unveraendert. description ist
// ab V1.1 editierbar (siehe fn_reference_event_update-Ueberladung mit
// p_description).
export type AdminReferenceEvent = {
  id: string;
  eventName: string;
  locationName?: string;
  city?: string;
  year?: number;
  description?: string;
  quoteText?: string;
  quoteAuthor?: string;
  quoteRole?: string;
  kind: 'hochzeit' | 'sonstiges';
  sortOrder: number;
};

export type SimilarBandReferences = {
  manual1?: string;
  manual2?: string;
  manual3?: string;
};

// Optionales Banddokument fuer Veranstalter (z. B. PDF-Praesentation),
// siehe supabase/band_documents_migration.sql. fileUrl/thumbnailUrl sind
// volle oeffentliche URLs, analog ImageAsset.url. Bewusst minimal (Paket
// 2A) -- kein Dokumenttyp, kein konfigurierbarer CTA-Text.
export type BandDocument = {
  id: string;
  title: string;
  audienceLabel: string;
  description?: string;
  fileUrl: string;
  thumbnailUrl?: string;
};

// "Klingt nach"-Mood mit stabilem Slug fuer URL-/Filterabgleich (z. B.
// /bands?mood=<slug>) -- klingtNach (Namen) bleibt fuer bestehende
// Anzeige-Verbraucher unveraendert erhalten, moods ist die zusaetzliche,
// klar typisierte Struktur fuer den Slug-Abgleich.
export type BandMood = {
  name: string;
  slug: string;
};

// Block "Event-Type-Anfrage-Label V1": eventTypes (Namen) bleibt fuer
// bestehende Anzeige-Verbraucher (Chips, Cards, Admin, JSON-LD)
// unveraendert erhalten. anfrageEventTypes ist die zusaetzliche, klar
// typisierte Struktur ausschliesslich fuer den nativen Anfragekontext:
// Schnittmengenbildung ueber slug (kanonische Identitaet), Anzeige/Submit
// ueber anfrageLabel ?? name. anfrageLabel ist null, wenn der Event Type
// kein eigenes Anfrage-Label hat (Fallback auf name).
export type BandAnfrageEventType = {
  name: string;
  slug: string;
  anfrageLabel: string | null;
};

// "Menschen hinter der Band" (Musiker-/Personenebene V1) -- ausschliesslich
// oeffentlich sichtbare Personen (RLS-gefiltert, siehe
// supabase/people_data_foundation_v1.sql: people.status='active',
// band_memberships.is_public=true). Analog anfrageEventTypes nur fuer
// Supabase-normalisierte Baender befuellt -- der Airtable-Pfad kennt keine
// Personenebene.
export type BandPersonInstrument = {
  name: string;
  slug: string;
};

export type BandPersonSummary = {
  id: string;
  name: string;
  slug: string;
  role?: string;
  instruments: BandPersonInstrument[];
  imageUrl?: string;
  // Fuer die Referenzzeile auf der Personenkarte (Auftrag "Bandseiten:
  // Musikerprofile auf den Personenkarten verlinken") -- identische Form
  // und Sortierung wie auf der Musikerseite selbst, siehe
  // lib/people/normalizePerson.ts::normalizePersonCredits. Leeres Array,
  // wenn die Person keine oeffentlichen Credits hat.
  credits: PublicPersonCredit[];
};

export type Band = {
  id: string;
  name: string;
  slug: string;
  status: 'active' | 'new' | 'inactive';

  category?: string;
  // Nur gesetzt, wenn band_band_types.is_primary tatsaechlich gepflegt ist
  // (category ist ohne Primaerart nur die erste Bandart nach sort_order).
  primaryBandart?: string;
  // Abweichende Bezeichnung nur fuer Profilkopf/Titel/Vorschau, siehe
  // lib/bands/publicProfileOverrides.ts.
  bandartLabel?: string;
  // Ort nicht anzeigen (Suche arbeitet weiter mit location), siehe oben.
  hideLocation?: boolean;
  // Oeffentliche Ortsangabe statt Stadt/Landkreis, siehe publicProfileOverrides.
  displayLocation?: string;
  // Ortsangabe im Seitentitel (nach "aus"), siehe publicProfileOverrides.
  titleLocation?: string;
  // Besetzung fuer die Faktenleiste, siehe oben.
  besetzungLabel?: string;
  bandartNames: string[];
  bandartSlugs: string[];
  // Besetzungsart (bands.lineup_type); leer/unbekannt wird wie 'band' behandelt.
  lineupType?: 'solomusiker' | 'duo' | 'trio' | 'quartett' | 'band' | 'bigband';
  eventTypes: string[];
  categorySlugs?: string[];
  // Optional wie categorySlugs: ausschliesslich fuer Supabase-normalisierte
  // Baender befuellt (siehe lib/supabase/normalizeBand.ts). Der Airtable-
  // Pfad (lib/airtable/normalizeBand.ts) liefert dieses Feld bewusst nicht
  // -- die Legacy-Anfrage-/Kontakt-Flows, die Airtable-Baender verwenden,
  // sind nicht Teil des nativen Anfragesystems.
  anfrageEventTypes?: BandAnfrageEventType[];

  // Nur fuer Supabase-normalisierte Baender befuellt (siehe
  // BandPersonSummary oben). Undefined statt leerem Array, wenn ueber
  // diesen Pfad gar nicht abgefragt wurde -- [] bedeutet "abgefragt, aber
  // aktuell niemand oeffentlich sichtbar".
  menschenHinterDerBand?: BandPersonSummary[];

  klingtNach: string[];
  moods: BandMood[];
  musikalischVerortet: string[];

  shortDescription?: string;
  // Wie shortDescription, aber OHNE den main_text-Kuerzungs-Fallback -- nur
  // gesetzt, wenn short_description oder slogan tatsaechlich gepflegt sind.
  // Ausschliesslich fuer den Bandprofil-Hero (BandHero.tsx): dort soll ohne
  // gepflegten Slogan lieber gar kein Text stehen als ein algorithmisch
  // gekuerzter main_text-Ausschnitt. shortDescription selbst bleibt fuer
  // alle anderen Konsumenten (BandCard, AuswahlBandCard, Explorer-Suche,
  // Meta-/OG-Description) unveraendert. Nur fuer Supabase-normalisierte
  // Baender befuellt.
  shortDescriptionExplicit?: string;
  description?: string;
  metaDescription?: string;

  websiteUrl?: string;
  youtubeVideoUrl?: string;

  logo?: ImageAsset;
  heroImage?: ImageAsset;
  thumbnailImage?: ImageAsset;
  gallery: ImageAsset[];

  location: BandLocation;
  weddingInfo?: WeddingInfo;
  socialLinks: SocialLinks;
  socialMediaStats?: SocialMediaStats;
  socialProfileMetrics?: SocialProfileMetrics;
  spotifyMonthlyListeners?: SpotifyMonthlyListeners;
  referenceEvents: ReferenceEvent[];
  similarBands: SimilarBandReferences;
  documents: BandDocument[];
  homepageReady: boolean;
};
