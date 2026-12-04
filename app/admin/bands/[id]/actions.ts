'use server'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { createAdminClient } from '@/lib/supabase/server'
import { getYouTubeEmbedUrl } from '@/lib/youtube'
import { compactRankSlots } from '@/lib/moods/sortAssignments'
import { compactRankSlots as compactRepertoireStyleSlots } from '@/lib/repertoireStyles/sortAssignments'
import { validateBandImageFile } from '@/lib/bandImages/validateImageFile'
import { buildBandImageStoragePath, BAND_MEDIA_BUCKET } from '@/lib/bandImages/storagePath'
import { deleteBandImageIfUnreferenced } from '@/lib/bandImages/deleteBandImageIfUnreferenced'
import { resolvePubliclyUsedMediaRow } from '@/lib/bandImages/resolveMediaRow'
import { BAND_CARD_REVALIDATION_PATHS } from '@/lib/bandImages/cardRevalidation'
import { requireAdminSession } from '@/lib/admin/requireAdminSession'
import { mapContactWriteError } from '@/lib/admin/bandContactValidation'
import { validateBandDocumentPdfFile } from '@/lib/bandDocuments/validatePdfFile'
import { deleteBandDocumentFileIfUnreferenced } from '@/lib/bandDocuments/deleteBandDocumentFileIfUnreferenced'
import { computeBandDocumentSwap } from '@/lib/bandDocuments/reorder'
import { compareBandDocuments } from '@/lib/bands/bandDocumentsSort'
import { parseReferenceEventQuoteInput } from '@/lib/bands/referenceEventQuote'
import { isValidUrl } from '@/lib/bandIntro/validation'
import { MAX_LENGTHS } from '@/lib/bandIntro/constants'
import { resolveSocialLinkWrite } from '@/lib/socialLinks/resolveSocialLinkWrite'
import {
  resolveSocialMetricsWrite,
  parseNonNegativeIntOrNull,
  parseNonFutureDateOrNull,
  type ExistingSocialMetrics,
} from '@/lib/socialLinks/resolveSocialMetricsWrite'
import { resolveSpotifyListenersWrite } from '@/lib/socialLinks/resolveSpotifyListenersWrite'

function str(fd: FormData, key: string): string {
  return ((fd.get(key) as string) ?? '').trim()
}

function nullIfEmpty(val: string): string | null {
  return val === '' ? null : val
}

function nullableBoolean(fd: FormData, key: string): boolean | null {
  const v = str(fd, key)
  if (v === 'true') return true
  if (v === 'false') return false
  return null
}

// ─────────────────────────────────────────
// Band validation (Sprint 2, unchanged)
// ─────────────────────────────────────────

// Social-Links (Instagram/Facebook/YouTube-Kanal/Spotify): dieselbe
// bereits vorhandene, geeignete URL-Validierung wie beim Bandvorstellen-
// Formular (lib/bandIntro/validation.ts::isValidUrl) -- erzwingt bereits
// zwingend http(s), lehnt javascript:/data:/file:/sonstige Schemata sowie
// CRLF-Injection ab. Bewusst NICHT auf die bestehende, laxere
// website_url-Pruefung (nur `new URL(...)` ohne Schema-Einschraenkung)
// umgestellt -- das waere ein themenfremdes Verhaltensaenderung an einem
// bereits bestehenden Feld.
const SOCIAL_URL_FIELDS = ['social_instagram', 'social_facebook', 'social_youtube', 'social_spotify'] as const

function validateEditBand(data: {
  name: string
  slug: string
  status: string
  lineup_flexibility: string
  lineup_type: string
  default_member_count: string
  website_url: string
  review_requested_at: string
  review_confirmed_at: string
  short_description: string
  slogan: string
  meta_description: string
  price_tier: string
  social_instagram: string
  social_facebook: string
  social_youtube: string
  social_spotify: string
}): Record<string, string> {
  const errors: Record<string, string> = {}

  if (!data.name) errors.name = 'Name ist erforderlich'
  else if (data.name.length > 200) errors.name = 'Max. 200 Zeichen'

  if (!data.slug) errors.slug = 'Slug ist erforderlich'
  else if (!/^[a-z0-9-]+$/.test(data.slug)) errors.slug = 'Nur Kleinbuchstaben, Zahlen und Bindestriche'

  const validStatuses = ['new', 'draft', 'active', 'paused', 'archived']
  if (!validStatuses.includes(data.status)) errors.status = 'Ungültiger Status'

  const validFlexibilities = ['fixed', 'flexible', 'modular', 'unknown']
  if (!validFlexibilities.includes(data.lineup_flexibility)) errors.lineup_flexibility = 'Ungültiger Wert'

  const validLineupTypes = ['solomusiker', 'duo', 'trio', 'quartett', 'band', 'bigband']
  if (!validLineupTypes.includes(data.lineup_type)) errors.lineup_type = 'Ungültiger Wert'

  if (data.default_member_count !== '') {
    const n = Number(data.default_member_count)
    if (!Number.isInteger(n) || n < 1 || n > 30) errors.default_member_count = 'Zahl zwischen 1 und 30'
  }

  if (data.website_url !== '') {
    try { new URL(data.website_url) } catch { errors.website_url = 'Ungültige URL' }
  }

  for (const field of ['review_requested_at', 'review_confirmed_at'] as const) {
    const v = data[field]
    if (v !== '' && (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v)))) {
      errors[field] = 'Bitte ein gültiges Datum eingeben'
    }
  }

  if (data.short_description.length > 300) errors.short_description = 'Max. 300 Zeichen'
  if (data.slogan.length > 200) errors.slogan = 'Max. 200 Zeichen'
  if (data.meta_description.length > 160) errors.meta_description = 'Max. 160 Zeichen'

  const validPriceTiers = ['', 'budget', 'mid', 'premium', 'on_request']
  if (!validPriceTiers.includes(data.price_tier)) errors.price_tier = 'Ungültiger Preis-Tier'

  for (const field of SOCIAL_URL_FIELDS) {
    const value = data[field]
    if (value !== '' && !isValidUrl(value, MAX_LENGTHS.websiteUrl)) {
      errors[field] = 'Ungültige URL (nur http/https)'
    }
  }

  return errors
}

export async function updateBandAction(formData: FormData): Promise<never> {
  await requireAdminSession()

  const id = str(formData, 'id')
  if (!id) redirect('/admin/bands')

  const data = {
    name: str(formData, 'name'),
    slug: str(formData, 'slug'),
    status: str(formData, 'status') || 'draft',
    lineup_flexibility: str(formData, 'lineup_flexibility') || 'unknown',
    lineup_type: str(formData, 'lineup_type') || 'band',
    default_member_count: str(formData, 'default_member_count'),
    website_url: str(formData, 'website_url'),
    review_requested_at: str(formData, 'review_requested_at'),
    review_confirmed_at: str(formData, 'review_confirmed_at'),
    short_description: str(formData, 'short_description'),
    slogan: str(formData, 'slogan'),
    meta_description: str(formData, 'meta_description'),
    main_text: str(formData, 'main_text'),
    price_range: str(formData, 'price_range'),
    price_tier: str(formData, 'price_tier'),
    wedding_description: str(formData, 'wedding_description'),
    wedding_possible_playtimes: str(formData, 'wedding_possible_playtimes'),
    wedding_constellation: str(formData, 'wedding_constellation'),
    wedding_fee_range: str(formData, 'wedding_fee_range'),
    social_instagram: str(formData, 'social_instagram'),
    social_facebook: str(formData, 'social_facebook'),
    social_youtube: str(formData, 'social_youtube'),
    social_spotify: str(formData, 'social_spotify'),
  }
  const is_published = formData.get('is_published') === '1'
  const wedding_kidnapping_bride = nullableBoolean(formData, 'wedding_kidnapping_bride')
  const wedding_moderation = nullableBoolean(formData, 'wedding_moderation')

  const errors = validateEditBand(data)

  // ---- Follower-Kennzahlen (Instagram/Facebook/YouTube): Format-/
  // Bereichspruefung VOR jedem Schreibzugriff, blockiert wie die uebrigen
  // validateEditBand-Felder die gesamte Speicherung bei ungueltiger
  // Eingabe (kein Teil-Write bei einem Tippfehler in einem Zahlenfeld).
  // Die eigentliche Geschaefts-Entscheidung (aendern/leeren/bestaetigen)
  // erfolgt spaeter je Plattform ueber resolveSocialMetricsWrite. ----
  const followersRawByPlatform = {
    instagram: str(formData, 'social_instagram_followers'),
    facebook: str(formData, 'social_facebook_followers'),
    youtube: str(formData, 'social_youtube_followers'),
  }
  const checkedAtRaw = str(formData, 'social_followers_checked_at')

  const igFollowersParsed = parseNonNegativeIntOrNull(followersRawByPlatform.instagram)
  const fbFollowersParsed = parseNonNegativeIntOrNull(followersRawByPlatform.facebook)
  const ytFollowersParsed = parseNonNegativeIntOrNull(followersRawByPlatform.youtube)
  const checkedAtParsed = parseNonFutureDateOrNull(checkedAtRaw)

  if (!igFollowersParsed.ok) errors.social_instagram_followers = 'Bitte eine nichtnegative ganze Zahl eingeben.'
  if (!fbFollowersParsed.ok) errors.social_facebook_followers = 'Bitte eine nichtnegative ganze Zahl eingeben.'
  if (!ytFollowersParsed.ok) errors.social_youtube_followers = 'Bitte eine nichtnegative ganze Zahl eingeben.'
  if (!checkedAtParsed.ok) errors.social_followers_checked_at = 'Bitte ein gültiges, nicht in der Zukunft liegendes Datum eingeben.'

  // ---- Spotify "Monatliche Hörer*innen" (eigene Kennzahl, eigenes
  // Erfassungsdatum, getrennt von den Follower-Zahlen): gleiche Format-/
  // Bereichsprüfung vor jedem Schreibzugriff. ----
  const spotifyListenersParsed = parseNonNegativeIntOrNull(str(formData, 'social_spotify_monthly_listeners'))
  const spotifyAsOfParsed = parseNonFutureDateOrNull(str(formData, 'social_spotify_monthly_listeners_as_of'))
  if (!spotifyListenersParsed.ok) errors.social_spotify_monthly_listeners = 'Bitte eine nichtnegative ganze Zahl eingeben.'
  if (!spotifyAsOfParsed.ok) errors.social_spotify_monthly_listeners_as_of = 'Bitte ein gültiges, nicht in der Zukunft liegendes Datum eingeben.'

  if (Object.keys(errors).length > 0) {
    const p = new URLSearchParams()
    for (const [k, v] of Object.entries(errors)) p.set(`e_${k}`, v)
    redirect(`/admin/bands/${id}?${p.toString()}`)
  }

  const followersParsedByPlatform: Record<'instagram' | 'facebook' | 'youtube', number | null> = {
    instagram: igFollowersParsed.ok ? igFollowersParsed.value : null,
    facebook: fbFollowersParsed.ok ? fbFollowersParsed.value : null,
    youtube: ytFollowersParsed.ok ? ytFollowersParsed.value : null,
  }
  const checkedAtDate = checkedAtParsed.ok ? checkedAtParsed.value : null
  const spotifyListeners = spotifyListenersParsed.ok ? spotifyListenersParsed.value : null
  const spotifyAsOf = spotifyAsOfParsed.ok ? spotifyAsOfParsed.value : null

  const client = createAdminClient()

  // Kontaktintegritaet (Produktentscheidung 23 / DoD 25): eine Band darf
  // nicht auf 'active' gesetzt werden, ohne einen gueltigen primaeren
  // Anfragekontakt zu besitzen — sonst waere sie ueber das native
  // Anfragesystem anfragbar, ohne dass eine Zustellung moeglich waere.
  if (data.status === 'active') {
    const { data: primaryContact } = await client
      .from('band_contacts')
      .select('email')
      .eq('band_id', id)
      .eq('is_primary_inquiry', true)
      .maybeSingle()
    if (!primaryContact?.email) {
      const p = new URLSearchParams()
      p.set('e_status', 'Aktivierung nicht möglich: kein gültiger primärer Anfragekontakt vorhanden. Bitte zuerst einen Anfragekontakt mit E-Mail hinterlegen.')
      redirect(`/admin/bands/${id}?${p.toString()}`)
    }
  }

  const { error: bandError } = await client
    .from('bands')
    .update({
      name: data.name,
      slug: data.slug,
      status: data.status,
      is_published,
      lineup_flexibility: data.lineup_flexibility,
      lineup_type: data.lineup_type,
      default_member_count: data.default_member_count === '' ? null : Number(data.default_member_count),
      website_url: nullIfEmpty(data.website_url),
      review_requested_at: nullIfEmpty(data.review_requested_at),
      review_confirmed_at: nullIfEmpty(data.review_confirmed_at),
    })
    .eq('id', id)

  if (bandError) {
    const p = new URLSearchParams()
    if (bandError.code === '23505') {
      p.set('e_slug', 'Dieser Slug ist bereits vergeben')
    } else if (bandError.code === '23514') {
      p.set('e_form', `Constraint-Fehler: ${bandError.message}`)
    } else {
      p.set('e_form', `Datenbankfehler: ${bandError.message}`)
    }
    redirect(`/admin/bands/${id}?${p.toString()}`)
  }

  const { error: profileError } = await client
    .from('band_profiles')
    .upsert(
      {
        band_id: id,
        short_description: nullIfEmpty(data.short_description),
        slogan: nullIfEmpty(data.slogan),
        meta_description: nullIfEmpty(data.meta_description),
        main_text: nullIfEmpty(data.main_text),
        price_range: nullIfEmpty(data.price_range),
        price_tier: nullIfEmpty(data.price_tier),
        wedding_description: nullIfEmpty(data.wedding_description),
        wedding_possible_playtimes: nullIfEmpty(data.wedding_possible_playtimes),
        wedding_constellation: nullIfEmpty(data.wedding_constellation),
        wedding_fee_range: nullIfEmpty(data.wedding_fee_range),
        wedding_kidnapping_bride,
        wedding_moderation,
      },
      { onConflict: 'band_id' },
    )

  if (profileError) {
    const p = new URLSearchParams()
    p.set('e_form', `Profil-Fehler: ${profileError.message}`)
    redirect(`/admin/bands/${id}?${p.toString()}`)
  }

  // ─────────────────────────────────────────
  // Social-Links (social_profiles): Instagram/Facebook/YouTube-Kanal/
  // Spotify. Bewusst KEIN blindes upsert -- (band_id, platform) besitzt
  // zwar einen Unique Constraint (live gegen Production verifiziert), aber
  // url ist NOT NULL: ein geleertes Feld kann eine bestehende Zeile mit
  // erhaltenswerten Metadaten (current_followers/current_following/
  // last_checked_at) nicht einfach auf NULL setzen. Deshalb je Plattform
  // gezielt lesen, dann entscheiden (vollstaendige Entscheidungsregel
  // siehe Abschlussbericht):
  //   Duplikate (>1 Zeile)        -> Plattform unveraendert
  //   vorhanden + geaendert       -> nur url aktualisieren
  //   vorhanden + geleert + keine Metadaten -> Zeile loeschen
  //   vorhanden + geleert + Metadaten        -> unveraendert, sichtbare Rueckmeldung
  //   fehlend + Wert              -> neue Zeile
  //   fehlend + leer              -> No-op
  // Fehler blockieren NICHT die bereits erfolgreich gespeicherten Felder
  // (bands/band_profiles/andere Plattformen) -- nur die betroffene
  // Plattform wird als Fehler zurueckgemeldet, der Rest gilt als
  // gespeichert.
  const SOCIAL_PLATFORM_FIELDS = {
    instagram: 'social_instagram',
    facebook: 'social_facebook',
    youtube: 'social_youtube',
    spotify: 'social_spotify',
  } as const

  // Follower-/Abonnentenzahl gibt es nur fuer Instagram/Facebook/YouTube,
  // nicht Spotify (Auftrag Abschnitt 3) -- daher eine eigene, kleinere
  // Lookup-Tabelle statt SOCIAL_PLATFORM_FIELDS zu erweitern.
  const FOLLOWER_FIELD_BY_PLATFORM = {
    instagram: 'social_instagram_followers',
    facebook: 'social_facebook_followers',
    youtube: 'social_youtube_followers',
  } as const
  const CHECKED_FIELD_BY_PLATFORM = {
    instagram: 'social_instagram_checked',
    facebook: 'social_facebook_checked',
    youtube: 'social_youtube_checked',
  } as const

  const socialErrors: Record<string, string> = {}

  for (const [platform, field] of Object.entries(SOCIAL_PLATFORM_FIELDS) as [
    keyof typeof SOCIAL_PLATFORM_FIELDS,
    (typeof SOCIAL_PLATFORM_FIELDS)[keyof typeof SOCIAL_PLATFORM_FIELDS],
  ][]) {
    const submittedUrl = nullIfEmpty(data[field])

    const { data: existingRows, error: readError } = await client
      .from('social_profiles')
      .select('id, url, current_followers, current_following, last_checked_at, monthly_listeners, monthly_listeners_as_of')
      .eq('band_id', id)
      .eq('platform', platform)

    if (readError) {
      socialErrors[field] = `Datenbankfehler beim Lesen: ${readError.message}`
      continue
    }

    const decision = resolveSocialLinkWrite(existingRows ?? [], submittedUrl)

    switch (decision.action) {
      case 'noop':
      case 'skip_duplicate':
        break

      case 'update': {
        const { error: updateError } = await client
          .from('social_profiles')
          .update({ url: decision.url })
          .eq('id', decision.rowId)
        if (updateError) socialErrors[field] = `Datenbankfehler: ${updateError.message}`
        break
      }

      case 'delete': {
        const { error: deleteError } = await client.from('social_profiles').delete().eq('id', decision.rowId)
        if (deleteError) socialErrors[field] = `Datenbankfehler: ${deleteError.message}`
        break
      }

      case 'insert': {
        const { error: insertError } = await client
          .from('social_profiles')
          .insert({ band_id: id, platform, url: decision.url })
        if (insertError) socialErrors[field] = `Datenbankfehler: ${insertError.message}`
        break
      }

      case 'blocked_has_metadata':
        // url ist NOT NULL und die Zeile besitzt erhaltenswerte Metadaten
        // -- nicht loeschbar. Zeile bleibt unveraendert, kein stilles
        // Verwerfen: sichtbare Rueckmeldung ueber den bestehenden
        // FieldError-Mechanismus. Da die Zeile unangetastet bleibt, zeigt
        // das Feld nach dem Reload automatisch wieder den bisherigen Wert.
        socialErrors[field] =
          'Link konnte nicht entfernt werden – vorhandene Statistiken/Metadaten bleiben erhalten. Bitte bei Bedarf direkt in der Datenbank anpassen.'
        break
    }

    // ---- Follower-/Abonnentenzahl (nur Instagram/Facebook/YouTube) --
    // eigener, unabhaengiger Schritt NACH der URL-Entscheidung, damit
    // auch eine gerade per 'insert' neu angelegte Zeile noch eine Zahl
    // erhalten kann. Wird uebersprungen, wenn nach der URL-Operation
    // keine eindeutige Zeile fuer diese Plattform (mehr) existiert
    // ('delete', 'skip_duplicate') oder die URL-Operation selbst bereits
    // fehlgeschlagen ist. ----
    const followersField = (FOLLOWER_FIELD_BY_PLATFORM as Record<string, string>)[platform]
    if (followersField && decision.action !== 'delete' && decision.action !== 'skip_duplicate' && !socialErrors[field]) {
      let metricsRowId: string | null = null
      let existingMetrics: ExistingSocialMetrics = { current_followers: null, last_checked_at: null }

      if (decision.action === 'insert') {
        // Zeile wurde soeben angelegt -- ihre id ist hier noch nicht
        // bekannt (insert() oben liefert sie nicht zurueck), daher gezielt
        // neu lesen. Frisch angelegte Zeile hat definitionsgemaess noch
        // keine Metrik-Historie.
        const { data: freshRow } = await client
          .from('social_profiles')
          .select('id, current_followers, last_checked_at')
          .eq('band_id', id)
          .eq('platform', platform)
          .maybeSingle()
        if (freshRow) {
          metricsRowId = freshRow.id
          existingMetrics = { current_followers: freshRow.current_followers, last_checked_at: freshRow.last_checked_at }
        }
      } else if (existingRows && existingRows.length === 1) {
        metricsRowId = existingRows[0].id
        existingMetrics = {
          current_followers: existingRows[0].current_followers,
          last_checked_at: existingRows[0].last_checked_at,
        }
      }

      if (metricsRowId) {
        const metricsDecision = resolveSocialMetricsWrite(existingMetrics, {
          submittedFollowers: followersParsedByPlatform[platform as 'instagram' | 'facebook' | 'youtube'],
          confirmChecked: formData.get((CHECKED_FIELD_BY_PLATFORM as Record<string, string>)[platform]) === '1',
          checkedAtDate,
        })

        if (metricsDecision.action === 'set') {
          const { error } = await client
            .from('social_profiles')
            .update({ current_followers: metricsDecision.current_followers, last_checked_at: metricsDecision.last_checked_at })
            .eq('id', metricsRowId)
          if (error) socialErrors[followersField] = `Datenbankfehler: ${error.message}`
        } else if (metricsDecision.action === 'clear') {
          const { error } = await client
            .from('social_profiles')
            .update({ current_followers: null, last_checked_at: null })
            .eq('id', metricsRowId)
          if (error) socialErrors[followersField] = `Datenbankfehler: ${error.message}`
        } else if (metricsDecision.action === 'error') {
          socialErrors[followersField] =
            'Bitte "geprüft" bestätigen und ein gültiges Datum angeben, um eine neue oder geänderte Zahl zu speichern.'
        }
      }
    }
  }

  // ---- Spotify "Monatliche Hörer*innen" (nur Plattform spotify) --------
  // Eigener Schritt NACH der URL-Schleife: erst dann steht fest, ob eine
  // eindeutige Spotify-Zeile existiert (auch eine gerade neu angelegte).
  // Ohne Spotify-Zeile (kein Link erfasst, oder Duplikate) kann kein Wert
  // gespeichert werden -- monthly_listeners haengt an social_profiles und
  // die Zeile braucht eine URL (NOT NULL). Wert und Datum werden immer
  // gemeinsam gesetzt oder gemeinsam geleert (CHECK in der Datenbank
  // erzwingt das zusätzlich). Kein Bezug zu current_followers.
  if (!socialErrors.social_spotify) {
    const { data: spotifyRows, error: spotifyReadError } = await client
      .from('social_profiles')
      .select('id, monthly_listeners, monthly_listeners_as_of')
      .eq('band_id', id)
      .eq('platform', 'spotify')

    if (spotifyReadError) {
      socialErrors.social_spotify_monthly_listeners = `Datenbankfehler beim Lesen: ${spotifyReadError.message}`
    } else if (!spotifyRows || spotifyRows.length !== 1) {
      if (spotifyListeners !== null) {
        socialErrors.social_spotify_monthly_listeners =
          spotifyRows && spotifyRows.length > 1
            ? 'Für Spotify existieren mehrere Einträge — bitte direkt in der Datenbank prüfen.'
            : 'Bitte zuerst den Spotify-Link erfassen, dann die Monatlichen Hörer*innen eintragen.'
      }
    } else {
      const listenersDecision = resolveSpotifyListenersWrite(
        {
          monthly_listeners: spotifyRows[0].monthly_listeners,
          monthly_listeners_as_of: spotifyRows[0].monthly_listeners_as_of,
        },
        { submittedListeners: spotifyListeners, submittedAsOf: spotifyAsOf },
      )

      if (listenersDecision.action === 'set') {
        const { error } = await client
          .from('social_profiles')
          .update({
            monthly_listeners: listenersDecision.monthly_listeners,
            monthly_listeners_as_of: listenersDecision.monthly_listeners_as_of,
          })
          .eq('id', spotifyRows[0].id)
        if (error) socialErrors.social_spotify_monthly_listeners = `Datenbankfehler: ${error.message}`
      } else if (listenersDecision.action === 'clear') {
        const { error } = await client
          .from('social_profiles')
          .update({ monthly_listeners: null, monthly_listeners_as_of: null })
          .eq('id', spotifyRows[0].id)
        if (error) socialErrors.social_spotify_monthly_listeners = `Datenbankfehler: ${error.message}`
      } else if (listenersDecision.action === 'error') {
        socialErrors.social_spotify_monthly_listeners_as_of = 'Bitte ein Erfassungsdatum angeben, um den Wert zu speichern.'
      }
    }
  }

  if (Object.keys(socialErrors).length > 0) {
    const p = new URLSearchParams({ saved: '1' })
    for (const [k, v] of Object.entries(socialErrors)) p.set(`e_${k}`, v)
    redirect(`/admin/bands/${id}?${p.toString()}`)
  }

  redirect(`/admin/bands/${id}?saved=1`)
}

// ─────────────────────────────────────────
// Contact helpers (Sprint 3)
// ─────────────────────────────────────────

const VALID_CONTACT_ROLES = ['management', 'booking', 'band_direct', 'technik', 'press'] as const
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

type ContactErrorCode =
  | 'missing_fields'
  | 'too_long'
  | 'invalid_role'
  | 'invalid_email'
  | 'duplicate_role'
  | 'primary_conflict'
  | 'check_failed'
  | 'invalid_contact'
  | 'db_error'
  | 'primary_required_active'
  | 'primary_email_required_active'

function validateContact(data: {
  contact_name: string
  email: string
  phone: string
  contact_role: string
  spitzname: string
  calls_me_as: string
}): ContactErrorCode | null {
  if (!data.contact_name && !data.email && !data.phone) return 'missing_fields'
  if (data.contact_name.length > 200) return 'too_long'
  if (data.phone.length > 80) return 'too_long'
  if (data.email.length > 254) return 'too_long'
  if (data.spitzname.length > 100) return 'too_long'
  if (data.calls_me_as.length > 100) return 'too_long'
  if (data.email && !EMAIL_REGEX.test(data.email)) return 'invalid_email'
  if (data.contact_role && !(VALID_CONTACT_ROLES as readonly string[]).includes(data.contact_role)) {
    return 'invalid_role'
  }
  return null
}

// ─────────────────────────────────────────
// createContactAction (Sprint 3)
// ─────────────────────────────────────────

export async function createContactAction(formData: FormData): Promise<never> {
  await requireAdminSession()

  const band_id = str(formData, 'band_id')
  const contact_name = str(formData, 'contact_name')
  const email = str(formData, 'email')
  const phone = str(formData, 'phone')
  const contact_role = str(formData, 'contact_role')
  const spitzname = str(formData, 'spitzname')
  const calls_me_as = str(formData, 'calls_me_as')
  const is_public = formData.get('is_public') === '1'
  const is_primary_inquiry = formData.get('is_primary_inquiry') === '1'

  const client = createAdminClient()

  // Band-Existenzprüfung
  const { data: band } = await client
    .from('bands')
    .select('id')
    .eq('id', band_id)
    .maybeSingle()
  if (!band) redirect(`/admin/bands?contact_error=invalid_contact`)

  // Feldvalidierung
  const validationError = validateContact({ contact_name, email, phone, contact_role, spitzname, calls_me_as })
  if (validationError) redirect(`/admin/bands/${band_id}?contact_error=${validationError}`)

  // Rollenkonflikt-Vorabprüfung (vor jedem Schreibvorgang)
  if (contact_role) {
    const { data: roleConflict } = await client
      .from('band_contacts')
      .select('id')
      .eq('band_id', band_id)
      .eq('contact_role', contact_role)
      .maybeSingle()
    if (roleConflict) redirect(`/admin/bands/${band_id}?contact_error=duplicate_role`)
  }

  // Codex-Nachtrag PR #26, zweiter Review, Befund 1: Kontakt anlegen und
  // optionaler Primaerwechsel laufen jetzt in EINEM Datenbankvorgang ueber
  // create_band_contact() (supabase/fn_set_primary_inquiry_contact.sql).
  // Schlaegt irgendeine Pruefung (Validierung, Rollenkonflikt, bei aktiver
  // Band fehlende gueltige E-Mail fuer einen primaeren Kontakt) fehl, bricht
  // die Funktion VOR jedem INSERT ab -- es kann keine teilweise angelegte,
  // nicht-primaere Kontaktzeile zurueckbleiben, anders als beim vorherigen
  // zweistufigen INSERT-dann-RPC-Ablauf. p_spitzname (Auftrag "Admin-
  // Bandsuche über Ansprechpartner + Feld Spitzname", supabase/
  // admin_search_bands_and_spitzname.sql): admin-only, nie öffentlich
  // ausgegeben (band_contacts bleibt RLS-gesperrt fuer anon).
  const { data: createdContact, error: createError } = await client.rpc('create_band_contact', {
    p_band_id: band_id,
    p_contact_name: contact_name,
    p_email: email,
    p_phone: phone,
    p_contact_role: contact_role,
    p_is_public: is_public,
    p_is_primary_inquiry: is_primary_inquiry,
    p_spitzname: spitzname,
  })
  if (createError) redirect(`/admin/bands/${band_id}?contact_error=${mapContactWriteError(createError)}`)

  // calls_me_as ("Wie nennt mich der Kontakt?") liegt bewusst ausserhalb der
  // Kontakt-RPCs (rein additive Spalte, RPCs unveraendert) und wird direkt
  // gesetzt. Admin-only, band_contacts ist fuer anon gesperrt.
  const createdId = (createdContact as { id?: string } | null)?.id
  if (calls_me_as && createdId) {
    const { error: callsError } = await client
      .from('band_contacts')
      .update({ calls_me_as })
      .eq('id', createdId)
    if (callsError) redirect(`/admin/bands/${band_id}?contact_error=db_error`)
  }

  redirect(`/admin/bands/${band_id}?contact_created=1`)
}

// ─────────────────────────────────────────
// updateContactAction (Sprint 3)
// ─────────────────────────────────────────

export async function updateContactAction(formData: FormData): Promise<never> {
  await requireAdminSession()

  const contact_id = str(formData, 'contact_id')
  const band_id = str(formData, 'band_id')
  const contact_name = str(formData, 'contact_name')
  const email = str(formData, 'email')
  const phone = str(formData, 'phone')
  const contact_role = str(formData, 'contact_role')
  const spitzname = str(formData, 'spitzname')
  const calls_me_as = str(formData, 'calls_me_as')
  const is_public = formData.get('is_public') === '1'
  const is_primary_inquiry = formData.get('is_primary_inquiry') === '1'

  const client = createAdminClient()

  // Ownership-Prüfung: Kontakt laden und band_id aus DB gegen Form-Wert prüfen
  const { data: existingContact } = await client
    .from('band_contacts')
    .select('band_id, is_primary_inquiry')
    .eq('id', contact_id)
    .maybeSingle()
  if (!existingContact || existingContact.band_id !== band_id) {
    redirect(`/admin/bands/${band_id}?contact_error=invalid_contact`)
  }

  // Feldvalidierung
  const validationError = validateContact({ contact_name, email, phone, contact_role, spitzname, calls_me_as })
  if (validationError) redirect(`/admin/bands/${band_id}?contact_error=${validationError}`)

  // Kontaktintegritaet (Produktentscheidung 23 / DoD 25): der letzte
  // gueltige primaere Anfragekontakt einer aktiven Band darf ueber diese
  // Aktion weder seine Primaer-Markierung noch eine gueltige E-Mail
  // verlieren. Ein Wechsel auf einen ANDEREN Kontakt bleibt moeglich —
  // dieser Guard greift nur, solange genau dieser Kontakt noch primaer ist.
  if (existingContact.is_primary_inquiry) {
    const { data: bandRow } = await client
      .from('bands')
      .select('status')
      .eq('id', band_id)
      .maybeSingle()
    if (bandRow?.status === 'active') {
      if (!is_primary_inquiry) {
        redirect(`/admin/bands/${band_id}?contact_error=primary_required_active`)
      }
      if (!email) {
        redirect(`/admin/bands/${band_id}?contact_error=primary_email_required_active`)
      }
    }
  }

  // Rollenkonflikt-Vorabprüfung (vor jedem Schreibvorgang)
  if (contact_role) {
    const { data: roleConflict } = await client
      .from('band_contacts')
      .select('id')
      .eq('band_id', band_id)
      .eq('contact_role', contact_role)
      .neq('id', contact_id)
      .maybeSingle()
    if (roleConflict) redirect(`/admin/bands/${band_id}?contact_error=duplicate_role`)
  }

  // Codex-Nachtrag PR #26, zweiter Review, Befund 2: Feldupdate und
  // optionaler Primaerwechsel (inkl. Zuruecksetzen eines bisherigen
  // Primaerkontakts) laufen jetzt in EINEM Datenbankvorgang ueber
  // update_band_contact() (supabase/fn_set_primary_inquiry_contact.sql).
  // Schlaegt irgendeine Pruefung fehl, bricht die Funktion VOR jedem UPDATE
  // ab -- der Zielkontakt bleibt in JEDEM Fehlerfall vollstaendig
  // unveraendert, ein zuvor primaerer ANDERER Kontakt bleibt unangetastet
  // primaer.
  const { error: updateError } = await client.rpc('update_band_contact', {
    p_contact_id: contact_id,
    p_band_id: band_id,
    p_contact_name: contact_name,
    p_email: email,
    p_phone: phone,
    p_contact_role: contact_role,
    p_is_public: is_public,
    p_is_primary_inquiry: is_primary_inquiry,
    p_spitzname: spitzname,
  })
  if (updateError) redirect(`/admin/bands/${band_id}?contact_error=${mapContactWriteError(updateError)}`)

  // calls_me_as: direkt gesetzt bzw. (leer) geloescht, siehe createContactAction.
  const { error: callsError } = await client
    .from('band_contacts')
    .update({ calls_me_as: calls_me_as === '' ? null : calls_me_as })
    .eq('id', contact_id)
  if (callsError) redirect(`/admin/bands/${band_id}?contact_error=db_error`)

  redirect(`/admin/bands/${band_id}?contact_saved=1`)
}

// ─────────────────────────────────────────
// deleteContactAction (Sprint 3 Stabilisierung)
// ─────────────────────────────────────────

export async function deleteContactAction(formData: FormData): Promise<never> {
  await requireAdminSession()

  const contact_id = str(formData, 'contact_id')
  const band_id = str(formData, 'band_id')

  const client = createAdminClient()

  const { data: existingContact } = await client
    .from('band_contacts')
    .select('band_id, is_primary_inquiry')
    .eq('id', contact_id)
    .maybeSingle()
  if (!existingContact || existingContact.band_id !== band_id) {
    redirect(`/admin/bands/${band_id}?contact_error=invalid_contact`)
  }

  // Kontaktintegritaet (Produktentscheidung 23 / DoD 25): der primaere
  // Anfragekontakt einer aktiven Band darf nicht geloescht werden.
  if (existingContact.is_primary_inquiry) {
    const { data: bandRow } = await client
      .from('bands')
      .select('status')
      .eq('id', band_id)
      .maybeSingle()
    if (bandRow?.status === 'active') {
      redirect(`/admin/bands/${band_id}?contact_error=primary_required_active`)
    }
  }

  const { error } = await client
    .from('band_contacts')
    .delete()
    .eq('id', contact_id)
    .eq('band_id', band_id)

  if (error) redirect(`/admin/bands/${band_id}?contact_error=db_error`)

  redirect(`/admin/bands/${band_id}?contact_deleted=1`)
}

// ─────────────────────────────────────────
// updateBandEventTypesAction (Sprint 4A)
// ─────────────────────────────────────────

export async function updateBandEventTypesAction(formData: FormData): Promise<never> {
  await requireAdminSession()

  const band_id = str(formData, 'band_id')
  const selected_ids = (formData.getAll('event_type_id') as string[])
    .map(v => v.trim())
    .filter(Boolean)

  if (!band_id) redirect('/admin/bands')

  const client = createAdminClient()

  // Band-Existenzprüfung
  const { data: band } = await client
    .from('bands')
    .select('id')
    .eq('id', band_id)
    .maybeSingle()
  if (!band) redirect(`/admin/bands?event_types_error=invalid_band`)

  // Aktuelle Zuordnungen der Band lesen
  const { data: currentData, error: currentError } = await client
    .from('band_event_types')
    .select('event_type_id')
    .eq('band_id', band_id)
  if (currentError) redirect(`/admin/bands/${band_id}?event_types_error=db_error`)

  const current_ids = new Set(
    (currentData ?? []).map(r => (r as { event_type_id: string }).event_type_id),
  )

  // Eingabe validieren: alle gewählten IDs müssen aktiv oder bereits zugeordnet sein
  if (selected_ids.length > 0) {
    const { data: activeData, error: activeError } = await client
      .from('event_types')
      .select('id')
      .eq('status', 'active')
    if (activeError) redirect(`/admin/bands/${band_id}?event_types_error=db_error`)

    const active_ids = new Set((activeData ?? []).map(t => (t as { id: string }).id))
    const allowed_ids = new Set([...active_ids, ...current_ids])
    if (selected_ids.some(id => !allowed_ids.has(id))) {
      redirect(`/admin/bands/${band_id}?event_types_error=invalid_event_type`)
    }
  }

  // Differenz berechnen
  const target_ids = new Set(selected_ids)
  const to_add = selected_ids.filter(id => !current_ids.has(id))
  const to_remove = [...current_ids].filter(id => !target_ids.has(id))

  // INSERT neue Zuordnungen
  if (to_add.length > 0) {
    const { error: insertError } = await client
      .from('band_event_types')
      .insert(to_add.map(event_type_id => ({ band_id, event_type_id, sort_order: 0 })))
    if (insertError) redirect(`/admin/bands/${band_id}?event_types_error=db_error`)
  }

  // DELETE entfernte Zuordnungen – doppelt abgesichert via band_id + event_type_id
  if (to_remove.length > 0) {
    const { error: deleteError } = await client
      .from('band_event_types')
      .delete()
      .eq('band_id', band_id)
      .in('event_type_id', to_remove)
    if (deleteError) redirect(`/admin/bands/${band_id}?event_types_error=db_error`)
  }

  redirect(`/admin/bands/${band_id}?event_types_saved=1`)
}

// ─────────────────────────────────────────
// updateBandBandTypesAction (Sprint 5)
// ─────────────────────────────────────────

export async function updateBandBandTypesAction(formData: FormData): Promise<never> {
  await requireAdminSession()

  const band_id = str(formData, 'band_id')
  const primary_band_type_id = str(formData, 'primary_band_type_id')
  const secondary_ids = (formData.getAll('secondary_band_type_id') as string[])
    .map(v => v.trim())
    .filter(Boolean)

  if (!band_id) redirect('/admin/bands')

  if (!primary_band_type_id) {
    redirect(`/admin/bands/${band_id}?band_types_error=missing_primary`)
  }

  if (secondary_ids.includes(primary_band_type_id)) {
    redirect(`/admin/bands/${band_id}?band_types_error=primary_in_secondary`)
  }

  const client = createAdminClient()

  // Band-Existenzprüfung
  const { data: band } = await client
    .from('bands')
    .select('id')
    .eq('id', band_id)
    .maybeSingle()
  if (!band) redirect(`/admin/bands?band_types_error=invalid_band`)

  // Alle übergebenen IDs gegen aktive band_types validieren
  const { data: activeData, error: activeError } = await client
    .from('band_types')
    .select('id')
    .eq('status', 'active')
  if (activeError) redirect(`/admin/bands/${band_id}?band_types_error=db_error`)

  const active_ids = new Set((activeData ?? []).map(t => (t as { id: string }).id))
  const all_submitted_ids = [primary_band_type_id, ...secondary_ids]
  if (all_submitted_ids.some(id => !active_ids.has(id))) {
    redirect(`/admin/bands/${band_id}?band_types_error=invalid_band_type`)
  }

  // Aktuellen Stand lesen
  const { data: currentData, error: currentError } = await client
    .from('band_band_types')
    .select('band_type_id, is_primary')
    .eq('band_id', band_id)
  if (currentError) redirect(`/admin/bands/${band_id}?band_types_error=db_error`)

  const current = (currentData ?? []) as { band_type_id: string; is_primary: boolean }[]
  const currentIds = new Set(current.map(r => r.band_type_id))

  // Schritt 1: Alte Primärzeile(n) zurücksetzen – MUSS vor Schritt 2 laufen
  const { error: clearError } = await client
    .from('band_band_types')
    .update({ is_primary: false })
    .eq('band_id', band_id)
    .eq('is_primary', true)
  if (clearError) redirect(`/admin/bands/${band_id}?band_types_error=db_error`)

  // Schritt 2: Neue Primärzeile setzen
  const { error: primaryError } = await client
    .from('band_band_types')
    .upsert(
      { band_id, band_type_id: primary_band_type_id, is_primary: true, sort_order: 0 },
      { onConflict: 'band_id,band_type_id' },
    )
  if (primaryError) redirect(`/admin/bands/${band_id}?band_types_error=db_error`)

  // Schritt 3: Sekundär-Diff
  const target_secondary = new Set(secondary_ids)

  const to_add = secondary_ids.filter(id => !currentIds.has(id))

  // Primärzeile explizit ausschließen – darf nie gelöscht werden
  const to_remove = current
    .filter(r => r.band_type_id !== primary_band_type_id && !target_secondary.has(r.band_type_id))
    .map(r => r.band_type_id)

  if (to_add.length > 0) {
    const { error: insertError } = await client
      .from('band_band_types')
      .insert(to_add.map(band_type_id => ({ band_id, band_type_id, is_primary: false, sort_order: 0 })))
    if (insertError) redirect(`/admin/bands/${band_id}?band_types_error=db_error`)
  }

  if (to_remove.length > 0) {
    const { error: deleteError } = await client
      .from('band_band_types')
      .delete()
      .eq('band_id', band_id)
      .in('band_type_id', to_remove)
    if (deleteError) redirect(`/admin/bands/${band_id}?band_types_error=db_error`)
  }

  redirect(`/admin/bands/${band_id}?band_types_saved=1`)
}

// ─────────────────────────────────────────
// updateBandVideoAction
// ─────────────────────────────────────────

export async function updateBandVideoAction(formData: FormData): Promise<never> {
  await requireAdminSession()

  const band_id = str(formData, 'band_id')
  if (!band_id) redirect('/admin/bands')

  // Datenverlust-Schutz: Sentinel ist nur vorhanden wenn das Video-Query beim
  // Seitenaufruf erfolgreich war. Fehlt er, brechen wir ab statt leer zu schreiben.
  const videoLoadedSentinel = formData.get('video_loaded')
  if (videoLoadedSentinel === null) {
    redirect(`/admin/bands/${band_id}?video_error=load_failed`)
  }

  const rawUrl = str(formData, 'youtube_url')
  const client = createAdminClient()

  if (!rawUrl) {
    // Leerfeld → bestehende YouTube-Row dieser Band löschen (kein Touch anderer Rows)
    const { error } = await client
      .from('videos')
      .delete()
      .eq('band_id', band_id)
      .eq('platform', 'youtube')
    if (error) redirect(`/admin/bands/${band_id}?video_error=db_error`)
    redirect(`/admin/bands/${band_id}?video_saved=1`)
  }

  // URL validieren
  if (!getYouTubeEmbedUrl(rawUrl)) {
    redirect(`/admin/bands/${band_id}?video_error=invalid_url`)
  }

  // DELETE + INSERT (kein upsert – kein bestätigter UNIQUE-Constraint auf videos(band_id, platform))
  const { error: deleteError } = await client
    .from('videos')
    .delete()
    .eq('band_id', band_id)
    .eq('platform', 'youtube')
  if (deleteError) redirect(`/admin/bands/${band_id}?video_error=db_error`)

  const { error: insertError } = await client
    .from('videos')
    .insert({ band_id, platform: 'youtube', url: rawUrl, sort_order: 1 })
  if (insertError) redirect(`/admin/bands/${band_id}?video_error=db_error`)

  redirect(`/admin/bands/${band_id}?video_saved=1`)
}

// ─────────────────────────────────────────
// updateLocationAction (Variante A-safe)
// Erlaubt nur UPDATE bestehender, exklusiver Locations.
// Kein INSERT, kein Clone, kein Umhängen von home_location_id.
// geo_point wird niemals geschrieben — Trigger trg_locations_geo_point übernimmt das.
// ─────────────────────────────────────────

export async function updateLocationAction(formData: FormData): Promise<never> {
  await requireAdminSession()

  const band_id = str(formData, 'band_id')
  if (!band_id) redirect('/admin/bands')

  const client = createAdminClient()

  // home_location_id immer frisch aus DB lesen — nie aus hidden form field vertrauen
  const { data: bandRow } = await client
    .from('bands')
    .select('home_location_id')
    .eq('id', band_id)
    .maybeSingle()

  if (!bandRow) redirect(`/admin/bands?location_error=invalid_band`)

  const home_location_id = bandRow.home_location_id as string | null
  if (!home_location_id) redirect(`/admin/bands/${band_id}?location_error=no_location`)

  // Eingabe validieren
  const plzRaw = str(formData, 'plz')
  const city_name = str(formData, 'city_name')
  const latStr = str(formData, 'latitude')
  const lonStr = str(formData, 'longitude')

  if (plzRaw !== '' && !/^\d{4,5}$/.test(plzRaw)) {
    redirect(`/admin/bands/${band_id}?location_error=invalid_plz`)
  }
  if (!city_name || city_name.length > 200) {
    redirect(`/admin/bands/${band_id}?location_error=invalid_city`)
  }

  // latitude und longitude müssen gemeinsam gesetzt oder gemeinsam leer sein
  const hasLat = latStr !== ''
  const hasLon = lonStr !== ''
  if (hasLat !== hasLon) {
    redirect(`/admin/bands/${band_id}?location_error=invalid_coordinates`)
  }

  let latitude: number | null = null
  let longitude: number | null = null
  if (hasLat && hasLon) {
    latitude = parseFloat(latStr)
    longitude = parseFloat(lonStr)
    if (!isFinite(latitude) || !isFinite(longitude)) {
      redirect(`/admin/bands/${band_id}?location_error=invalid_coordinates`)
    }
  }

  // Exklusivitätsprüfung: wie viele Bands nutzen dieselbe home_location_id?
  const { count: usageCount, error: countError } = await client
    .from('bands')
    .select('*', { count: 'exact', head: true })
    .eq('home_location_id', home_location_id)

  if (countError || usageCount === null) {
    redirect(`/admin/bands/${band_id}?location_error=db_error`)
  }
  if (usageCount !== 1) {
    redirect(`/admin/bands/${band_id}?location_error=shared_location`)
  }

  // UPDATE — nur erlaubte Felder, geo_point niemals in payload
  const { error: updateError } = await client
    .from('locations')
    .update({
      plz: plzRaw || null,
      city_name,
      latitude,
      longitude,
    })
    .eq('id', home_location_id)

  if (updateError) redirect(`/admin/bands/${band_id}?location_error=db_error`)

  redirect(`/admin/bands/${band_id}?location_saved=1`)
}

// ─────────────────────────────────────────
// searchLocationsAction (Home-Location wechseln — Suche)
// Reiner Read gegen public.locations. Gibt Treffer direkt zurück
// (kein redirect) — bewusste Abweichung vom sonstigen Actions-Muster,
// weil eine Trefferliste (bis zu 20 Zeilen) über Redirect/searchParams
// zu serialisieren unnötig fragil wäre. plz-coords.json wird hier
// NICHT verwendet — das ist die Frontend-Suchquelle für /bands, nicht
// die DB-Wahrheit.
// ─────────────────────────────────────────

export type LocationSearchResult = {
  id: string
  plz: string | null
  city_name: string
  landkreis: string | null
  regierungsbezirk: string | null
  bundesland: string | null
  country: string | null
  country_code: string | null
  geo_complete: boolean
  band_count: number
}

export type LocationSearchOutcome =
  | { ok: true; results: LocationSearchResult[] }
  | { ok: false; error: 'empty_query' | 'db_error' }

export async function searchLocationsAction(query: string): Promise<LocationSearchOutcome> {
  await requireAdminSession()

  const trimmed = query.trim()
  if (!trimmed) return { ok: false, error: 'empty_query' }

  const client = createAdminClient()
  const isPlzLike = /^\d{4,5}$/.test(trimmed)

  let dbQuery = client
    .from('locations')
    .select('id, plz, city_name, landkreis, regierungsbezirk, bundesland, country, country_code, latitude, longitude')
    .limit(20)

  dbQuery = isPlzLike
    ? dbQuery.eq('plz', trimmed)
    : dbQuery.ilike('city_name', `%${trimmed}%`)

  const { data, error } = await dbQuery
  if (error) return { ok: false, error: 'db_error' }

  const rows = data ?? []
  if (rows.length === 0) return { ok: true, results: [] }

  // band_count für alle Treffer gebündelt ermitteln (1 Query statt bis zu 20 Einzel-Counts)
  const locationIds = rows.map((loc) => loc.id as string)
  const { data: usageRows, error: usageError } = await client
    .from('bands')
    .select('home_location_id')
    .in('home_location_id', locationIds)

  if (usageError) return { ok: false, error: 'db_error' }

  const countByLocationId = new Map<string, number>()
  for (const row of usageRows ?? []) {
    const locId = row.home_location_id as string | null
    if (!locId) continue
    countByLocationId.set(locId, (countByLocationId.get(locId) ?? 0) + 1)
  }

  // Reihenfolge von rows bleibt unverändert – Map liefert nur die Zusatzwerte
  const results: LocationSearchResult[] = rows.map((loc) => ({
    id: loc.id as string,
    plz: loc.plz as string | null,
    city_name: loc.city_name as string,
    landkreis: loc.landkreis as string | null,
    regierungsbezirk: loc.regierungsbezirk as string | null,
    bundesland: loc.bundesland as string | null,
    country: loc.country as string | null,
    country_code: loc.country_code as string | null,
    geo_complete: loc.latitude != null && loc.longitude != null,
    band_count: countByLocationId.get(loc.id as string) ?? 0,
  }))

  return { ok: true, results }
}

// ─────────────────────────────────────────
// reassignLocationAction (Home-Location wechseln — Write)
// Einziges geschriebenes Feld: bands.home_location_id.
// Kein Insert/Update an locations, kein geo_point-Write, kein
// updated_at im Payload (Trigger trg_bands_updated_at übernimmt das,
// per SQL Editor verifiziert). Kein Exklusivitäts-Gate nötig, da der
// Write nur eine Zeile in bands betrifft, keine geteilte locations-Zeile.
// ─────────────────────────────────────────

export async function reassignLocationAction(formData: FormData): Promise<never> {
  await requireAdminSession()

  const band_id = str(formData, 'band_id')
  const new_location_id = str(formData, 'new_location_id')

  if (!band_id) redirect('/admin/bands')
  if (!new_location_id) {
    redirect(`/admin/bands/${band_id}?location_reassign_error=missing_target`)
  }

  const client = createAdminClient()

  // home_location_id immer frisch aus DB lesen — nie aus hidden form field vertrauen
  const { data: bandRow } = await client
    .from('bands')
    .select('home_location_id')
    .eq('id', band_id)
    .maybeSingle()

  if (!bandRow) redirect(`/admin/bands?location_reassign_error=band_not_found`)

  const current_location_id = bandRow.home_location_id as string | null

  // No-Op-Guard: Ziel ist bereits die aktuelle Home-Location
  if (current_location_id === new_location_id) {
    redirect(`/admin/bands/${band_id}?location_reassign_error=same_location`)
  }

  // Existenzprüfung der Ziel-Location
  const { data: targetLocation } = await client
    .from('locations')
    .select('id')
    .eq('id', new_location_id)
    .maybeSingle()

  if (!targetLocation) {
    redirect(`/admin/bands/${band_id}?location_reassign_error=location_not_found`)
  }

  // Einziger Write: nur home_location_id, kein Touch an locations
  const { error: updateError } = await client
    .from('bands')
    .update({ home_location_id: new_location_id })
    .eq('id', band_id)

  if (updateError) redirect(`/admin/bands/${band_id}?location_reassign_error=db_error`)

  redirect(`/admin/bands/${band_id}?location_reassign_saved=1`)
}

// ─────────────────────────────────────────
// createLocationAndAssignAction (Neuen Ort anlegen + Home-Location setzen)
// Schreibt genau eine neue Zeile in locations (INSERT, nie UPDATE/DELETE)
// und setzt danach bands.home_location_id der aktuellen Band. geo_point wird
// nicht geschrieben. Vor dem Insert wird serverseitig auf Dubletten geprüft
// (über searchLocationsAction): gleiche PLZ im selben Land blockiert immer,
// gleicher Ortsname (ohne Groß-/Kleinschreibung) blockiert, solange nicht
// bewusst allow_same_name gesetzt ist (z. B. Stadt mit mehreren PLZ).
// Gibt bei Fehlern/Treffern ein Ergebnis zurück, bei Erfolg redirect.
// ─────────────────────────────────────────

const NEW_LOCATION_COUNTRIES: Record<string, { country: string; plzPattern: RegExp }> = {
  de: { country: 'Deutschland', plzPattern: /^\d{5}$/ },
  at: { country: 'Österreich', plzPattern: /^\d{4}$/ },
}

export type CreateLocationOutcome =
  | {
      ok: false
      error:
        | 'invalid_plz'
        | 'invalid_city'
        | 'invalid_country'
        | 'invalid_region'
        | 'invalid_coordinates'
        | 'band_not_found'
        | 'db_error'
    }
  | {
      ok: false
      error: 'duplicates'
      plzConflict: boolean
      matches: LocationSearchResult[]
    }

async function findDuplicateLocations(
  plz: string,
  cityName: string,
  countryCode: string,
): Promise<{ ok: true; plzMatches: LocationSearchResult[]; nameMatches: LocationSearchResult[] } | { ok: false }> {
  const [byPlz, byCity] = await Promise.all([searchLocationsAction(plz), searchLocationsAction(cityName)])
  if (!byPlz.ok || !byCity.ok) return { ok: false }

  const plzMatches = byPlz.results.filter((r) => r.country_code === countryCode && r.plz === plz)
  const plzIds = new Set(plzMatches.map((r) => r.id))
  const wanted = cityName.trim().toLowerCase()
  const nameMatches = byCity.results.filter(
    (r) => !plzIds.has(r.id) && r.country_code === countryCode && r.city_name.trim().toLowerCase() === wanted,
  )
  return { ok: true, plzMatches, nameMatches }
}

export async function createLocationAndAssignAction(formData: FormData): Promise<CreateLocationOutcome> {
  await requireAdminSession()

  const band_id = str(formData, 'band_id')
  const country_code = str(formData, 'country_code')
  const plz = str(formData, 'plz')
  const city_name = str(formData, 'city_name')
  const landkreis = nullIfEmpty(str(formData, 'landkreis'))
  const regierungsbezirk = nullIfEmpty(str(formData, 'regierungsbezirk'))
  const bundesland = nullIfEmpty(str(formData, 'bundesland'))
  const latStr = str(formData, 'latitude')
  const lonStr = str(formData, 'longitude')
  const allowSameName = str(formData, 'allow_same_name') === '1'

  const countryRule = NEW_LOCATION_COUNTRIES[country_code]
  if (!countryRule) return { ok: false, error: 'invalid_country' }
  if (!countryRule.plzPattern.test(plz)) return { ok: false, error: 'invalid_plz' }
  if (!city_name || city_name.length > 200) return { ok: false, error: 'invalid_city' }
  for (const region of [landkreis, regierungsbezirk, bundesland]) {
    if (region !== null && region.length > 200) return { ok: false, error: 'invalid_region' }
  }

  // Koordinaten: gemeinsam gesetzt oder gemeinsam leer, im gültigen Bereich
  let latitude: number | null = null
  let longitude: number | null = null
  if ((latStr !== '') !== (lonStr !== '')) return { ok: false, error: 'invalid_coordinates' }
  if (latStr !== '' && lonStr !== '') {
    latitude = parseFloat(latStr)
    longitude = parseFloat(lonStr)
    if (
      !isFinite(latitude) || !isFinite(longitude) ||
      latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180
    ) {
      return { ok: false, error: 'invalid_coordinates' }
    }
  }

  const client = createAdminClient()

  const { data: bandRow } = await client.from('bands').select('id').eq('id', band_id).maybeSingle()
  if (!bandRow) return { ok: false, error: 'band_not_found' }

  const dupes = await findDuplicateLocations(plz, city_name, country_code)
  if (!dupes.ok) return { ok: false, error: 'db_error' }
  if (dupes.plzMatches.length > 0 || (dupes.nameMatches.length > 0 && !allowSameName)) {
    return {
      ok: false,
      error: 'duplicates',
      plzConflict: dupes.plzMatches.length > 0,
      matches: [...dupes.plzMatches, ...dupes.nameMatches],
    }
  }

  const { data: inserted, error: insertError } = await client
    .from('locations')
    .insert({
      plz,
      city_name,
      landkreis,
      regierungsbezirk,
      bundesland,
      country: countryRule.country,
      country_code,
      latitude,
      longitude,
    })
    .select('id')
    .single()

  if (insertError || !inserted) {
    // Unique (country_code, plz) als letzte Sicherung bei gleichzeitigem Anlegen
    if (insertError?.code === '23505') {
      const retry = await findDuplicateLocations(plz, city_name, country_code)
      if (retry.ok && retry.plzMatches.length > 0) {
        return { ok: false, error: 'duplicates', plzConflict: true, matches: retry.plzMatches }
      }
    }
    return { ok: false, error: 'db_error' }
  }

  const { error: assignError } = await client
    .from('bands')
    .update({ home_location_id: inserted.id as string })
    .eq('id', band_id)
  if (assignError) return { ok: false, error: 'db_error' }

  redirect(`/admin/bands/${band_id}?location_reassign_saved=created`)
}

// ─────────────────────────────────────────
// updateSimilarBandsAction (RPC public.set_similar_bands)
// Schreibt ausschliesslich ueber die SECURITY DEFINER RPC -- service_role
// hat bewusst KEINE INSERT/UPDATE/DELETE-Table-Grants auf band_relations.
// Duplikat-/Selbstreferenz-/Max-3-/Status-Pruefung laeuft atomar in der
// RPC; diese Action mapped nur die resultierenden PL-Fehlercodes auf
// stabile String-Codes fuer die Fehlermeldungs-Map in page.tsx.
// ─────────────────────────────────────────

const SIMILAR_ERRCODE_TO_SLUG: Record<string, string> = {
  PL001: 'similar_source_not_found',
  PL002: 'similar_target_not_found',
  PL003: 'similar_target_not_active',
  PL004: 'similar_self_reference',
  PL005: 'similar_too_many_targets',
  PL006: 'similar_duplicate_target',
  PL007: 'similar_targets_required',
  PL008: 'similar_null_target',
}

const SIMILAR_MESSAGE_SLUGS = new Set(Object.values(SIMILAR_ERRCODE_TO_SLUG))

// Primaer ueber error.code (PL-ERRCODE), error.message (Slug) nur als
// Fallback, danach genereller db_error-Fallback.
function similarErrorCode(error: { code?: string | null; message?: string | null }): string {
  if (error.code && SIMILAR_ERRCODE_TO_SLUG[error.code]) return SIMILAR_ERRCODE_TO_SLUG[error.code]
  if (error.message && SIMILAR_MESSAGE_SLUGS.has(error.message)) return error.message
  return 'db_error'
}

export async function updateSimilarBandsAction(formData: FormData): Promise<never> {
  await requireAdminSession()

  const band_id = str(formData, 'band_id')
  if (!band_id) redirect('/admin/bands')

  const client = createAdminClient()

  // band_id ist nur Lookup-Key -- Band frisch aus der DB lesen, nie aus
  // dem Hidden Field selbst fuer die RPC vertrauen
  const { data: bandRow } = await client
    .from('bands')
    .select('id')
    .eq('id', band_id)
    .maybeSingle()

  if (!bandRow) redirect(`/admin/bands?similar_error=similar_source_not_found`)

  // Slot-Werte -- leere Slots herausfiltern, Reihenfolge = Rank-Reihenfolge.
  // Kompaktierung passiert hier; die RPC kompaktiert selbst nicht nach.
  const p_target_band_ids = [
    str(formData, 'slot_1'),
    str(formData, 'slot_2'),
    str(formData, 'slot_3'),
  ].filter((v) => v !== '')

  const { error } = await client.rpc('set_similar_bands', {
    p_source_band_id: bandRow.id,
    p_target_band_ids,
  })

  if (error) redirect(`/admin/bands/${bandRow.id}?similar_error=${similarErrorCode(error)}`)

  redirect(`/admin/bands/${bandRow.id}?similar_saved=1`)
}

// ─────────────────────────────────────────
// updateBandMoodsAction (RPC public.set_band_moods)
// Schreibt ausschliesslich ueber die SECURITY DEFINER RPC -- service_role
// hat bewusst KEINE INSERT/UPDATE/DELETE-Table-Grants auf band_moods
// (siehe supabase/band_moods_admin_write_lockdown.sql). Maximal-4-/
// Duplikat-/Aktiv-Pruefung laeuft atomar in der RPC; diese Action
// mapped nur die resultierenden PL-Fehlercodes auf stabile String-Codes
// fuer die Fehlermeldungs-Map in page.tsx.
// ─────────────────────────────────────────

const MOOD_ERRCODE_TO_SLUG: Record<string, string> = {
  PM001: 'mood_band_not_found',
  PM002: 'mood_targets_required',
  PM003: 'mood_too_many',
  PM004: 'mood_null_target',
  PM005: 'mood_duplicate',
  PM006: 'mood_not_found',
  PM007: 'mood_not_active',
}

const MOOD_MESSAGE_SLUGS = new Set(Object.values(MOOD_ERRCODE_TO_SLUG))

// Primaer ueber error.code (PL-ERRCODE), error.message (Slug) nur als
// Fallback, danach genereller db_error-Fallback.
function moodErrorCode(error: { code?: string | null; message?: string | null }): string {
  if (error.code && MOOD_ERRCODE_TO_SLUG[error.code]) return MOOD_ERRCODE_TO_SLUG[error.code]
  if (error.message && MOOD_MESSAGE_SLUGS.has(error.message)) return error.message
  return 'db_error'
}

export async function updateBandMoodsAction(formData: FormData): Promise<never> {
  await requireAdminSession()

  const band_id = str(formData, 'band_id')
  if (!band_id) redirect('/admin/bands')

  const client = createAdminClient()

  // band_id ist nur Lookup-Key -- Band frisch aus der DB lesen, nie aus
  // dem Hidden Field selbst fuer die RPC vertrauen
  const { data: bandRow } = await client
    .from('bands')
    .select('id')
    .eq('id', band_id)
    .maybeSingle()

  if (!bandRow) redirect(`/admin/bands?mood_error=mood_band_not_found`)

  // Slot-Werte -- leere Zwischenplaetze herausfiltern, Reihenfolge =
  // Rang-Reihenfolge. Kompaktierung passiert hier (lib/moods/sortAssignments.ts);
  // die RPC kompaktiert selbst nicht nach, sie nimmt die Array-Position
  // als sort_order.
  const p_mood_ids = compactRankSlots([
    str(formData, 'slot_1') || null,
    str(formData, 'slot_2') || null,
    str(formData, 'slot_3') || null,
    str(formData, 'slot_4') || null,
  ])

  const { error } = await client.rpc('set_band_moods', {
    p_band_id: bandRow.id,
    p_mood_ids,
  })

  if (error) redirect(`/admin/bands/${bandRow.id}?mood_error=${moodErrorCode(error)}`)

  redirect(`/admin/bands/${bandRow.id}?mood_saved=1`)
}

// ─────────────────────────────────────────
// updateBandRepertoireStylesAction (RPC public.set_band_repertoire_styles)
// Schreibt ausschliesslich ueber die bereits live ausgerollte, bestehende
// SECURITY DEFINER RPC public.set_band_repertoire_styles (siehe
// supabase/fn_set_band_repertoire_styles.sql -- Production-Rollout
// "Musikalisch verortet" abgeschlossen und verifiziert). Diese Datei wird
// fuer den Admin-Schreibpfad unveraendert wiederverwendet, keine zweite
// RPC. service_role hat bewusst KEINE INSERT/UPDATE/DELETE-Table-Grants
// auf band_repertoire_styles. Maximal-3-/Duplikat-/Aktiv-Pruefung laeuft
// atomar in der RPC; diese Action mapped nur die resultierenden
// PL-Fehlercodes (PR001-PR007) auf stabile String-Codes fuer die
// Fehlermeldungs-Map in page.tsx.
// ─────────────────────────────────────────

const REPERTOIRE_STYLE_ERRCODE_TO_SLUG: Record<string, string> = {
  PR001: 'repertoire_band_not_found',
  PR002: 'repertoire_targets_required',
  PR003: 'repertoire_too_many',
  PR004: 'repertoire_null_target',
  PR005: 'repertoire_duplicate',
  PR006: 'repertoire_style_not_found',
  PR007: 'repertoire_style_not_active',
}

const REPERTOIRE_STYLE_MESSAGE_SLUGS = new Set(Object.values(REPERTOIRE_STYLE_ERRCODE_TO_SLUG))

// Primaer ueber error.code (PL-ERRCODE), error.message (Slug) nur als
// Fallback, danach genereller db_error-Fallback.
function repertoireStyleErrorCode(error: { code?: string | null; message?: string | null }): string {
  if (error.code && REPERTOIRE_STYLE_ERRCODE_TO_SLUG[error.code]) return REPERTOIRE_STYLE_ERRCODE_TO_SLUG[error.code]
  if (error.message && REPERTOIRE_STYLE_MESSAGE_SLUGS.has(error.message)) return error.message
  return 'db_error'
}

export async function updateBandRepertoireStylesAction(formData: FormData): Promise<never> {
  await requireAdminSession()

  const band_id = str(formData, 'band_id')
  if (!band_id) redirect('/admin/bands')

  const client = createAdminClient()

  // band_id ist nur Lookup-Key -- Band frisch aus der DB lesen, nie aus
  // dem Hidden Field selbst fuer die RPC vertrauen
  const { data: bandRow } = await client
    .from('bands')
    .select('id')
    .eq('id', band_id)
    .maybeSingle()

  if (!bandRow) redirect(`/admin/bands?repertoire_error=repertoire_band_not_found`)

  // Rang-Werte -- leere Zwischenplaetze herausfiltern, Reihenfolge = Rang-
  // Reihenfolge. Kompaktierung passiert hier (lib/repertoireStyles/
  // sortAssignments.ts); die RPC kompaktiert selbst nicht nach, sie nimmt
  // die Array-Position als sort_order.
  const p_repertoire_style_ids = compactRepertoireStyleSlots([
    str(formData, 'slot_1') || null,
    str(formData, 'slot_2') || null,
    str(formData, 'slot_3') || null,
  ])

  const { error } = await client.rpc('set_band_repertoire_styles', {
    p_band_id: bandRow.id,
    p_repertoire_style_ids,
  })

  if (error) redirect(`/admin/bands/${bandRow.id}?repertoire_error=${repertoireStyleErrorCode(error)}`)

  redirect(`/admin/bands/${bandRow.id}?repertoire_saved=1`)
}

// ─────────────────────────────────────────
// updateBandHeroImageAction
//
// Ersetzt ausschliesslich das Hero-Bild (media_assets.role='hero') einer
// Band. Kein neuer Schreibweg: derselbe service_role-Server-Action-Pfad
// wie alle anderen Admin-Mutationen in dieser Datei (createAdminClient()
// bypasst RLS fuer Tabellen UND Storage gleichermassen -- kein direkter
// Client-Upload, keine neue RPC, keine Supabase-Auth).
//
// Ablauf (siehe Analysebericht "Bandbilder pflegen"):
//   1. Datei validieren (Groesse + tatsaechliche Datei-Signatur, nicht nur
//      Name/MIME-Type -- lib/bandImages/validateImageFile.ts)
//   2. Neues Objekt unter NEUEM, eindeutigem Pfad hochladen (altes Objekt
//      bleibt zu diesem Zeitpunkt unangetastet)
//   3. Bestehenden hero-Datensatz gezielt per id aktualisieren (nur
//      `url`, `updated_at` wird durch den bestehenden DB-Trigger
//      trg_media_assets_updated_at automatisch gepflegt) -- oder, falls
//      keiner existiert, genau einen neuen anlegen. Kein Delete-then-
//      Insert, kein pauschales Loeschen vor dem Update.
//   4. Erst NACH erfolgreichem DB-Write wird versucht, das alte
//      Storage-Objekt zu entfernen (best effort, nicht kritisch)
//   5. Admin-Seite, oeffentliche Bandseite UND dieselben Card-Routen wie
//      beim Thumbnail-Wechsel revalidieren (/bands, /veranstaltung/[slug])
//      -- BandCard zeigt thumbnailImage ?? heroImage, ein Hero-Wechsel bei
//      einer Band ohne Thumbnail wirkt also auch dort (Codex-Review PR #16)
//
// Bei mehreren bestehenden hero-Zeilen (kein UNIQUE-Constraint auf
// (band_id, role) in public.media_assets) wird ueber
// lib/bandImages/resolveMediaRow.ts exakt die Zeile ermittelt, die das
// oeffentliche Frontend tatsaechlich anzeigt (kleinster sort_order,
// identisch zu lib/supabase/normalizeBand.ts). Nur bei echtem
// sort_order-Gleichstand (nicht sicher bestimmbar, welche Zeile oeffentlich
// verwendet wird) bricht die Action fail-closed ab, ohne zu schreiben.
// ─────────────────────────────────────────

function heroImageErrorRedirect(bandId: string, code: string): never {
  redirect(`/admin/bands/${bandId}?hero_image_error=${code}`)
}

const HERO_ALT_MAX = 150

// Speichert die Bildbeschreibung (media_assets.alt_text) des Hero-Bildes,
// ohne das Bild selbst anzufassen. Die Zeile wird mit derselben
// Konfliktaufloesung wie beim Upload bestimmt (mehrdeutig -> Abbruch ohne
// Schreiben). Leeres Feld (auch nur Leerzeichen): alt_text wird auf NULL
// gesetzt -- die oeffentliche Bandseite gibt dann ihren Ersatztext
// "Livefoto von <Bandname>" aus (normalizeBand.ts).
export async function updateBandHeroImageAltAction(formData: FormData): Promise<never> {
  await requireAdminSession()

  const band_id = str(formData, 'band_id')
  const altText = str(formData, 'alt_text')
  if (!band_id) redirect('/admin/bands')

  const client = createAdminClient()

  const { data: bandRow } = await client
    .from('bands')
    .select('id, slug, name')
    .eq('id', band_id)
    .maybeSingle()

  if (!bandRow) redirect(`/admin/bands?hero_image_error=hero_image_band_not_found`)
  if (altText.length > HERO_ALT_MAX) heroImageErrorRedirect(bandRow.id, 'hero_image_alt_too_long')

  const { data: existingHeroRows, error: heroLoadError } = await client
    .from('media_assets')
    .select('id, url, alt_text, role, sort_order, source_provider')
    .eq('band_id', bandRow.id)
    .eq('role', 'hero')

  if (heroLoadError) heroImageErrorRedirect(bandRow.id, 'hero_image_load_failed')

  const resolution = resolvePubliclyUsedMediaRow(existingHeroRows ?? [])
  if (resolution.kind === 'ambiguous') heroImageErrorRedirect(bandRow.id, 'hero_image_ambiguous')
  if (resolution.kind !== 'resolved' || !resolution.row) heroImageErrorRedirect(bandRow.id, 'hero_image_no_image')

  const { error: updateError } = await client
    .from('media_assets')
    .update({ alt_text: altText === '' ? null : altText })
    .eq('id', resolution.row.id)
    .eq('band_id', bandRow.id)
    .eq('role', 'hero')

  if (updateError) heroImageErrorRedirect(bandRow.id, 'db_error')

  revalidatePath(`/admin/bands/${bandRow.id}`)
  revalidatePath(`/band/${bandRow.slug}`)
  for (const { path, type } of BAND_CARD_REVALIDATION_PATHS) revalidatePath(path, type)

  redirect(`/admin/bands/${bandRow.id}?hero_image_saved=1`)
}

export async function updateBandHeroImageAction(formData: FormData): Promise<never> {
  await requireAdminSession()

  const band_id = str(formData, 'band_id')
  if (!band_id) redirect('/admin/bands')

  const client = createAdminClient()

  // band_id ist nur Lookup-Key -- Band frisch aus der DB lesen
  const { data: bandRow } = await client
    .from('bands')
    .select('id, slug, name')
    .eq('id', band_id)
    .maybeSingle()

  if (!bandRow) redirect(`/admin/bands?hero_image_error=hero_image_band_not_found`)

  // ---- 1. Datei aus dem FormData lesen ----
  const file = formData.get('hero_image')
  if (!(file instanceof File) || file.size === 0) {
    heroImageErrorRedirect(bandRow.id, 'hero_image_file_required')
  }

  const bytes = new Uint8Array(await file.arrayBuffer())
  const validation = await validateBandImageFile(bytes)
  if (!validation.ok) {
    heroImageErrorRedirect(bandRow.id, `hero_image_${validation.errorCode}`)
  }

  // ---- Bestehende hero-Zeile(n) laden (jeglicher Status, fuer die
  // Konfliktbestimmung -- media_assets kennt keinen "status" wie
  // repertoire_styles, daher hier nur Existenz/Mehrfachbestand relevant) ----
  const { data: existingHeroRows, error: heroLoadError } = await client
    .from('media_assets')
    .select('id, url, alt_text, role, sort_order, source_provider')
    .eq('band_id', bandRow.id)
    .eq('role', 'hero')

  if (heroLoadError) heroImageErrorRedirect(bandRow.id, 'hero_image_load_failed')

  const resolution = resolvePubliclyUsedMediaRow(existingHeroRows ?? [])
  if (resolution.kind === 'ambiguous') {
    // Mehrere hero-Zeilen mit identischem sort_order: nicht sicher
    // bestimmbar, welche das oeffentliche Frontend zeigt. Fail-closed --
    // kein Upload, kein Write. Struktureller Mehrfachbestand ist ein
    // B-Punkt (Datenhygiene), kein automatisches Aufraeumen hier.
    heroImageErrorRedirect(bandRow.id, 'hero_image_ambiguous')
  }

  // ---- 2. Upload unter neuem, eindeutigem Pfad ----
  const uniqueSuffix = crypto.randomUUID()
  const storagePath = buildBandImageStoragePath(bandRow.slug, 'hero', validation.ext, uniqueSuffix)

  const { error: uploadError } = await client.storage
    .from(BAND_MEDIA_BUCKET)
    .upload(storagePath, bytes, { contentType: validation.contentType, upsert: false })

  if (uploadError) heroImageErrorRedirect(bandRow.id, 'hero_image_upload_failed')

  const newUrl = client.storage.from(BAND_MEDIA_BUCKET).getPublicUrl(storagePath).data.publicUrl

  // ---- 3. Bestehende Zeile gezielt per id aktualisieren, oder genau
  // eine neue anlegen. Kein Delete-then-Insert. ----
  let dbError: { message: string } | null = null
  let oldUrl: string | null = null

  if (resolution.kind === 'resolved' && resolution.row) {
    oldUrl = resolution.row.url
    const { error } = await client
      .from('media_assets')
      .update({ url: newUrl })
      .eq('id', resolution.row.id)
    dbError = error
  } else {
    const { error } = await client.from('media_assets').insert({
      band_id: bandRow.id,
      url: newUrl,
      role: 'hero',
      alt_text: `${bandRow.name} live`,
      source_provider: 'supabase_storage',
      sort_order: 0,
    })
    dbError = error
  }

  if (dbError) {
    // DB-Write fehlgeschlagen: bestehendes Bild bleibt referenziert. Das
    // gerade hochgeladene, noch nicht verwendete Objekt wird best effort
    // wieder entfernt -- ein Fehler dabei wird nur geloggt, aendert aber
    // nichts am (weiterhin funktionierenden) alten Zustand.
    const { error: cleanupError } = await client.storage.from(BAND_MEDIA_BUCKET).remove([storagePath])
    if (cleanupError) {
      console.error(`[hero-image] Cleanup nach fehlgeschlagenem DB-Update nicht moeglich (${storagePath}): ${cleanupError.message}`)
    }
    heroImageErrorRedirect(bandRow.id, 'hero_image_db_update_failed')
  }

  // ---- 4. Altes Storage-Objekt erst jetzt, nach erfolgreichem
  // DB-Update, und nur ohne verbleibende Referenz entfernen (best effort;
  // siehe deleteBandImageIfUnreferenced.ts) ----
  if (oldUrl) {
    await deleteBandImageIfUnreferenced(client, oldUrl, 'hero-image')
  }

  // ---- 5. Revalidieren: Admin-Seite (force-dynamic ohnehin immer frisch,
  // hier zur Explizitheit), oeffentliche Bandseite, sowie dieselben
  // Card-Routen wie beim Thumbnail-Wechsel (lib/bandImages/cardRevalidation.ts).
  // Ohne diese Revalidierung wuerde die ISR-gecachte Card (revalidate=300)
  // bis zu 5 Minuten das alte Hero-Bild zeigen. Keine globale Site-Invalidierung. ----
  revalidatePath(`/admin/bands/${bandRow.id}`)
  revalidatePath(`/band/${bandRow.slug}`)
  for (const { path, type } of BAND_CARD_REVALIDATION_PATHS) revalidatePath(path, type)

  redirect(`/admin/bands/${bandRow.id}?hero_image_saved=1`)
}

// ─────────────────────────────────────────
// updateBandThumbnailAction
//
// Ersetzt ausschliesslich das Thumbnail (media_assets.role='thumbnail')
// einer Band -- das eigenstaendig gepflegte Bild fuer Band-Cards. Ein
// Hero-Wechsel aendert dieses Bild nicht und umgekehrt (beide Editoren
// laden/aktualisieren jeweils nur ihre eigene role-Zeile).
//
// Gleicher Ablauf und dieselben rollenneutralen lib/bandImages-Module wie
// beim Hero-Upload (validateBandImageFile, buildBandImageStoragePath,
// resolvePubliclyUsedMediaRow, deleteBandImageIfUnreferenced) -- keine
// zweite Validierungs- oder Konfliktaufloesungslogik. Kein neuer
// Schreibweg: derselbe service_role-Server-Action-Pfad wie alle anderen
// Admin-Mutationen (createAdminClient()).
//
// Revalidierung unterscheidet sich bewusst vom Hero-Pfad: BandCard
// (components/BandCard.tsx) zeigt `thumbnailImage ?? heroImage` und wird
// auf /bands (BandExplorer) und /veranstaltung/[slug] (BandGrid, ISR mit
// generateStaticParams) gerendert -- beide lesen ueber
// getAllBandsFromSupabase() media_assets inkl. role. /band/[slug] selbst
// ist `force-dynamic` (immer frisch, kein Cache zum Invalidieren) und
// zeigt das Thumbnail dieser Band nirgends direkt (nur als interner
// heroImage-Fallback, falls kein Hero existiert -- durch force-dynamic
// ohnehin ohne revalidatePath sofort aktuell). Homepage und
// /ueber-mich beziehen Banddaten weiterhin aus Airtable, nicht aus
// media_assets, und werden daher bewusst nicht revalidiert.
// ─────────────────────────────────────────

function thumbnailErrorRedirect(bandId: string, code: string): never {
  redirect(`/admin/bands/${bandId}?thumbnail_error=${code}`)
}

export async function updateBandThumbnailAction(formData: FormData): Promise<never> {
  await requireAdminSession()

  const band_id = str(formData, 'band_id')
  if (!band_id) redirect('/admin/bands')

  const client = createAdminClient()

  const { data: bandRow } = await client
    .from('bands')
    .select('id, slug, name')
    .eq('id', band_id)
    .maybeSingle()

  if (!bandRow) redirect(`/admin/bands?thumbnail_error=thumbnail_band_not_found`)

  // ---- 1. Datei aus dem FormData lesen ----
  const file = formData.get('thumbnail_image')
  if (!(file instanceof File) || file.size === 0) {
    thumbnailErrorRedirect(bandRow.id, 'thumbnail_file_required')
  }

  const bytes = new Uint8Array(await file.arrayBuffer())
  const validation = await validateBandImageFile(bytes)
  if (!validation.ok) {
    thumbnailErrorRedirect(bandRow.id, `thumbnail_${validation.errorCode}`)
  }

  // ---- Bestehende thumbnail-Zeile(n) laden ----
  const { data: existingThumbnailRows, error: thumbnailLoadError } = await client
    .from('media_assets')
    .select('id, url, alt_text, role, sort_order, source_provider')
    .eq('band_id', bandRow.id)
    .eq('role', 'thumbnail')

  if (thumbnailLoadError) thumbnailErrorRedirect(bandRow.id, 'thumbnail_load_failed')

  const resolution = resolvePubliclyUsedMediaRow(existingThumbnailRows ?? [])
  if (resolution.kind === 'ambiguous') {
    // Mehrere thumbnail-Zeilen mit identischem sort_order: nicht sicher
    // bestimmbar, welche das oeffentliche Frontend zeigt. Fail-closed --
    // kein Upload, kein Write. Struktureller Mehrfachbestand ist ein
    // B-Punkt (Datenhygiene), kein automatisches Aufraeumen hier.
    thumbnailErrorRedirect(bandRow.id, 'thumbnail_ambiguous')
  }

  // ---- 2. Upload unter neuem, eindeutigem Pfad ----
  const uniqueSuffix = crypto.randomUUID()
  const storagePath = buildBandImageStoragePath(bandRow.slug, 'thumbnail', validation.ext, uniqueSuffix)

  const { error: uploadError } = await client.storage
    .from(BAND_MEDIA_BUCKET)
    .upload(storagePath, bytes, { contentType: validation.contentType, upsert: false })

  if (uploadError) thumbnailErrorRedirect(bandRow.id, 'thumbnail_upload_failed')

  const newUrl = client.storage.from(BAND_MEDIA_BUCKET).getPublicUrl(storagePath).data.publicUrl

  // ---- 3. Bestehende Zeile gezielt per id aktualisieren, oder genau
  // eine neue anlegen. Kein Delete-then-Insert. ----
  let dbError: { message: string } | null = null
  let oldUrl: string | null = null

  if (resolution.kind === 'resolved' && resolution.row) {
    oldUrl = resolution.row.url
    const { error } = await client
      .from('media_assets')
      .update({ url: newUrl })
      .eq('id', resolution.row.id)
    dbError = error
  } else {
    const { error } = await client.from('media_assets').insert({
      band_id: bandRow.id,
      url: newUrl,
      role: 'thumbnail',
      alt_text: `${bandRow.name} live`,
      source_provider: 'supabase_storage',
      sort_order: 0,
    })
    dbError = error
  }

  if (dbError) {
    // DB-Write fehlgeschlagen: bestehendes Bild bleibt referenziert. Das
    // gerade hochgeladene, noch nicht verwendete Objekt wird best effort
    // wieder entfernt -- ein Fehler dabei wird nur geloggt, aendert aber
    // nichts am (weiterhin funktionierenden) alten Zustand.
    const { error: cleanupError } = await client.storage.from(BAND_MEDIA_BUCKET).remove([storagePath])
    if (cleanupError) {
      console.error(`[thumbnail-image] Cleanup nach fehlgeschlagenem DB-Update nicht moeglich (${storagePath}): ${cleanupError.message}`)
    }
    thumbnailErrorRedirect(bandRow.id, 'thumbnail_db_update_failed')
  }

  // ---- 4. Altes Storage-Objekt erst jetzt, nach erfolgreichem
  // DB-Update, und nur ohne verbleibende Referenz entfernen (best effort;
  // siehe deleteBandImageIfUnreferenced.ts) ----
  if (oldUrl) {
    await deleteBandImageIfUnreferenced(client, oldUrl, 'thumbnail-image')
  }

  // ---- 5. Revalidieren: Admin-Seite, sowie dieselben Card-Routen wie
  // beim Hero-Wechsel (lib/bandImages/cardRevalidation.ts). /band/[slug]
  // ist force-dynamic (kein Cache) und zeigt hier nicht das eigene
  // Thumbnail, daher bewusst nicht Teil dieser Liste -- siehe
  // Funktions-Kommentar oben. ----
  revalidatePath(`/admin/bands/${bandRow.id}`)
  for (const { path, type } of BAND_CARD_REVALIDATION_PATHS) revalidatePath(path, type)

  redirect(`/admin/bands/${bandRow.id}?thumbnail_saved=1`)
}

// ─────────────────────────────────────────
// Bandlogo (media_assets.role='logo')
//
// Gleicher Ablauf und dieselben rollenneutralen lib/bandImages-Module wie
// bei Hero/Thumbnail (validateBandImageFile, buildBandImageStoragePath,
// resolvePubliclyUsedMediaRow, deleteBandImageIfUnreferenced) -- keine
// zweite Validierungs- oder Konfliktaufloesungslogik, keine neue Regel
// "neuester Datensatz gewinnt". role='logo' ist bereits ein zulaessiger
// Wert des bestehenden CHECK-Constraints (siehe supabase/proudleut-schema.sql)
// und bereits produktiv befuellt (114 Bands, live gegen Production
// verifiziert) -- keine Migration noetig.
//
// removeBandLogoAction ist neu (Hero/Thumbnail haben aktuell keine eigene
// Entfernen-Funktion): da Logo wie Hero/Thumbnail eine Einzelzeilen-Rolle
// ist (kein sort_order-Neudurchnummerieren wie bei der Galerie noetig),
// genuegt ein direktes DELETE der eindeutig aufgeloesten Zeile -- keine
// RPC noetig, kein Delete-by-role (das wuerde bei einer -- eigentlich
// blockierten -- Ambiguitaet mehr als eine Zeile treffen).
//
// Revalidierung bewusst ohne BAND_CARD_REVALIDATION_PATHS: das Logo wird
// ausschliesslich auf /band/[slug] (BandHero.tsx) gerendert, nicht auf
// Band-Cards (siehe components/BandCard.tsx) -- gleiches Prinzip wie beim
// Thumbnail (dort umgekehrt: Card-Routen ja, Bandseite nein), nur mit
// vertauschten Rollen.
// ─────────────────────────────────────────

function logoErrorRedirect(bandId: string, code: string): never {
  redirect(`/admin/bands/${bandId}?logo_error=${code}`)
}

export async function updateBandLogoAction(formData: FormData): Promise<never> {
  await requireAdminSession()

  const band_id = str(formData, 'band_id')
  if (!band_id) redirect('/admin/bands')

  const client = createAdminClient()

  const { data: bandRow } = await client
    .from('bands')
    .select('id, slug, name')
    .eq('id', band_id)
    .maybeSingle()

  if (!bandRow) redirect(`/admin/bands?logo_error=logo_band_not_found`)

  // ---- 1. Datei aus dem FormData lesen ----
  const file = formData.get('logo_image')
  if (!(file instanceof File) || file.size === 0) {
    logoErrorRedirect(bandRow.id, 'logo_file_required')
  }

  const bytes = new Uint8Array(await file.arrayBuffer())
  const validation = await validateBandImageFile(bytes)
  if (!validation.ok) {
    logoErrorRedirect(bandRow.id, `logo_${validation.errorCode}`)
  }

  // ---- Bestehende logo-Zeile(n) laden ----
  const { data: existingLogoRows, error: logoLoadError } = await client
    .from('media_assets')
    .select('id, url, alt_text, role, sort_order, source_provider')
    .eq('band_id', bandRow.id)
    .eq('role', 'logo')

  if (logoLoadError) logoErrorRedirect(bandRow.id, 'logo_load_failed')

  const resolution = resolvePubliclyUsedMediaRow(existingLogoRows ?? [])
  if (resolution.kind === 'ambiguous') {
    // Mehrere logo-Zeilen mit identischem sort_order: nicht sicher
    // bestimmbar, welche das oeffentliche Frontend zeigt. Fail-closed --
    // kein Upload, kein Write, keine automatische Bereinigung.
    logoErrorRedirect(bandRow.id, 'logo_ambiguous')
  }

  // ---- 2. Upload unter neuem, eindeutigem Pfad ----
  const uniqueSuffix = crypto.randomUUID()
  const storagePath = buildBandImageStoragePath(bandRow.slug, 'logo', validation.ext, uniqueSuffix)

  const { error: uploadError } = await client.storage
    .from(BAND_MEDIA_BUCKET)
    .upload(storagePath, bytes, { contentType: validation.contentType, upsert: false })

  if (uploadError) logoErrorRedirect(bandRow.id, 'logo_upload_failed')

  const newUrl = client.storage.from(BAND_MEDIA_BUCKET).getPublicUrl(storagePath).data.publicUrl

  // ---- 3. Bestehende Zeile gezielt per id aktualisieren, oder genau
  // eine neue anlegen. Kein Delete-then-Insert. ----
  let dbError: { message: string } | null = null
  let oldUrl: string | null = null

  if (resolution.kind === 'resolved' && resolution.row) {
    oldUrl = resolution.row.url
    const { error } = await client
      .from('media_assets')
      .update({ url: newUrl })
      .eq('id', resolution.row.id)
    dbError = error
  } else {
    const { error } = await client.from('media_assets').insert({
      band_id: bandRow.id,
      url: newUrl,
      role: 'logo',
      alt_text: `${bandRow.name} Logo`,
      source_provider: 'supabase_storage',
      sort_order: 0,
    })
    dbError = error
  }

  if (dbError) {
    // DB-Write fehlgeschlagen: bestehendes Logo bleibt referenziert. Das
    // gerade hochgeladene, noch nicht verwendete Objekt wird best effort
    // wieder entfernt -- ein Fehler dabei wird nur geloggt, aendert aber
    // nichts am (weiterhin funktionierenden) alten Zustand.
    const { error: cleanupError } = await client.storage.from(BAND_MEDIA_BUCKET).remove([storagePath])
    if (cleanupError) {
      console.error(`[logo-image] Cleanup nach fehlgeschlagenem DB-Update nicht moeglich (${storagePath}): ${cleanupError.message}`)
    }
    logoErrorRedirect(bandRow.id, 'logo_db_update_failed')
  }

  // ---- 4. Altes Storage-Objekt erst jetzt, nach erfolgreichem
  // DB-Update, und nur ohne verbleibende Referenz entfernen (best effort;
  // siehe deleteBandImageIfUnreferenced.ts) ----
  if (oldUrl) {
    await deleteBandImageIfUnreferenced(client, oldUrl, 'logo-image')
  }

  // ---- 5. Revalidieren: Admin-Seite, oeffentliche Bandseite (zeigt das
  // Logo direkt in BandHero.tsx). Keine Card-Routen -- das Logo erscheint
  // dort nicht. ----
  revalidatePath(`/admin/bands/${bandRow.id}`)
  revalidatePath(`/band/${bandRow.slug}`)

  redirect(`/admin/bands/${bandRow.id}?logo_saved=1`)
}

export async function removeBandLogoAction(formData: FormData): Promise<never> {
  await requireAdminSession()

  const band_id = str(formData, 'band_id')
  if (!band_id) redirect('/admin/bands')

  const client = createAdminClient()

  const { data: bandRow } = await client
    .from('bands')
    .select('id, slug')
    .eq('id', band_id)
    .maybeSingle()

  if (!bandRow) redirect(`/admin/bands?logo_error=logo_band_not_found`)

  const { data: existingLogoRows, error: logoLoadError } = await client
    .from('media_assets')
    .select('id, url, alt_text, role, sort_order, source_provider')
    .eq('band_id', bandRow.id)
    .eq('role', 'logo')

  if (logoLoadError) logoErrorRedirect(bandRow.id, 'logo_load_failed')

  const resolution = resolvePubliclyUsedMediaRow(existingLogoRows ?? [])
  if (resolution.kind === 'ambiguous') {
    // Gleiches Fail-closed-Prinzip wie beim Upload: keine automatische
    // Bereinigung, kein Loeschversuch bei Mehrdeutigkeit.
    logoErrorRedirect(bandRow.id, 'logo_ambiguous')
  }
  if (resolution.kind !== 'resolved') {
    // Kein Logo vorhanden -- der Entfernen-Button wird im UI nur bei
    // vorhandenem Logo angezeigt, dies ist daher nur eine defensive
    // Absicherung (z. B. bei veraltetem, bereits geaendertem Zustand).
    logoErrorRedirect(bandRow.id, 'logo_remove_target_missing')
  }

  // ---- Genau die eine eindeutig aufgeloeste Zeile loeschen -- kein
  // Delete-by-role (das koennte bei struktureller Mehrdeutigkeit mehr als
  // eine Zeile treffen, ist hier aber ohnehin durch den Guard oben
  // ausgeschlossen). ----
  const { error: deleteError } = await client
    .from('media_assets')
    .delete()
    .eq('id', resolution.row.id)

  if (deleteError) logoErrorRedirect(bandRow.id, 'logo_remove_failed')

  // ---- Storage-Objekt erst nach erfolgreichem DB-Delete und nur ohne
  // verbleibende Referenz entfernen (best effort; siehe
  // deleteBandImageIfUnreferenced.ts). ----
  await deleteBandImageIfUnreferenced(client, resolution.row.url, 'logo-image')

  revalidatePath(`/admin/bands/${bandRow.id}`)
  revalidatePath(`/band/${bandRow.slug}`)

  redirect(`/admin/bands/${bandRow.id}?logo_removed=1`)
}

// ─────────────────────────────────────────
// Galerie (media_assets.role='gallery')
//
// Anders als Hero/Thumbnail sind hier mehrere Zeilen pro Band normal.
// Reihenfolge ueber sort_order; nach jedem Schreibvorgang luecken- und
// duplikatfrei 1..n.
//
// Architektur (Codex-Review PR #16, supabase/fn_band_gallery_mutations_v2.sql):
// Add, Delete und Reorder derselben Band laufen ausschliesslich ueber
// drei RPCs, die jeweils zu Beginn ihrer Transaktion dieselbe
// public.bands-Zeile per SELECT ... FOR UPDATE sperren. Dadurch
// serialisieren sich alle drei Mutationstypen fuer dieselbe Band
// gegeneinander (Operationen anderer Bands bleiben unabhaengig) -- ein
// vorheriger, rein PostgREST-seitiger Ansatz (getrennte Read-then-Write-
// Schritte fuer Add, Bulk-upsert() fuer Reorder) konnte bei parallelen
// Aufrufen fuer dieselbe Band das Limit von 10 Bildern verletzen (Add)
// oder eine zwischenzeitlich geloeschte Zeile per upsert() erneut
// einfuegen (Reorder-Resurrection). Reorder verwendet serverseitig
// ausschliesslich UPDATE auf bereits durch FOR UPDATE bestaetigte,
// existierende Zeilen -- nie INSERT/UPSERT.
// ─────────────────────────────────────────

function galleryErrorRedirect(bandId: string, code: string): never {
  redirect(`/admin/bands/${bandId}?gallery_error=${code}`)
}

// Fehlercodes aller drei Galerie-RPCs (siehe
// supabase/fn_band_gallery_mutations_v2.sql) auf stabile String-Codes fuer
// die Fehlermeldungs-Map in page.tsx mappen -- gleiches Muster wie
// repertoireStyleErrorCode() fuer set_band_repertoire_styles.
const GALLERY_RPC_ERRCODE_TO_SLUG: Record<string, string> = {
  GA001: 'gallery_target_not_found',
  GA002: 'gallery_target_wrong_band',
  GA003: 'gallery_target_wrong_role',
  GA004: 'gallery_band_not_found',
  GA005: 'gallery_limit_reached',
  GA006: 'gallery_invalid_direction',
}

const GALLERY_RPC_MESSAGE_SLUGS = new Set(Object.values(GALLERY_RPC_ERRCODE_TO_SLUG))

function galleryRpcErrorCode(error: { code?: string | null; message?: string | null }): string {
  if (error.code && GALLERY_RPC_ERRCODE_TO_SLUG[error.code]) return GALLERY_RPC_ERRCODE_TO_SLUG[error.code]
  if (error.message && GALLERY_RPC_MESSAGE_SLUGS.has(error.message)) return error.message
  return 'db_error'
}

export async function addBandGalleryImageAction(formData: FormData): Promise<never> {
  await requireAdminSession()

  const band_id = str(formData, 'band_id')
  if (!band_id) redirect('/admin/bands')

  const client = createAdminClient()

  const { data: bandRow } = await client
    .from('bands')
    .select('id, slug, name')
    .eq('id', band_id)
    .maybeSingle()

  if (!bandRow) redirect(`/admin/bands?gallery_error=gallery_band_not_found`)

  // ---- 1. Datei aus dem FormData lesen ----
  const file = formData.get('gallery_image')
  if (!(file instanceof File) || file.size === 0) {
    galleryErrorRedirect(bandRow.id, 'gallery_file_required')
  }

  const bytes = new Uint8Array(await file.arrayBuffer())
  const validation = await validateBandImageFile(bytes)
  if (!validation.ok) {
    galleryErrorRedirect(bandRow.id, `gallery_${validation.errorCode}`)
  }

  // ---- 2. Upload unter neuem, eindeutigem Pfad ----
  const uniqueSuffix = crypto.randomUUID()
  const storagePath = buildBandImageStoragePath(bandRow.slug, 'gallery', validation.ext, uniqueSuffix)

  const { error: uploadError } = await client.storage
    .from(BAND_MEDIA_BUCKET)
    .upload(storagePath, bytes, { contentType: validation.contentType, upsert: false })

  if (uploadError) galleryErrorRedirect(bandRow.id, 'gallery_upload_failed')

  const newUrl = client.storage.from(BAND_MEDIA_BUCKET).getPublicUrl(storagePath).data.publicUrl

  // ---- 3. Atomare Add-RPC: Limitpruefung (max. 10, fachliche Autoritaet
  // -- eine etwaige UI-Vorabpruefung ist nur Komfort), Positionsvergabe
  // und Insert in EINER Transaktion, serialisiert per Bandzeilen-Lock
  // gegen gleichzeitige Add/Delete/Reorder-Aufrufe derselben Band. ----
  const { error: rpcError } = await client.rpc('add_band_gallery_image', {
    p_band_id: bandRow.id,
    p_url: newUrl,
    p_alt_text: `${bandRow.name} live`,
  })

  if (rpcError) {
    // DB-Write fehlgeschlagen (z. B. Limit erreicht): das gerade
    // hochgeladene, noch nicht verwendete Objekt wird best effort wieder
    // entfernt.
    const { error: cleanupError } = await client.storage.from(BAND_MEDIA_BUCKET).remove([storagePath])
    if (cleanupError) {
      console.error(`[gallery-image] Cleanup nach fehlgeschlagenem Add-RPC-Aufruf nicht moeglich (${storagePath}): ${cleanupError.message}`)
    }
    galleryErrorRedirect(bandRow.id, galleryRpcErrorCode(rpcError))
  }

  revalidatePath(`/admin/bands/${bandRow.id}`)
  revalidatePath(`/band/${bandRow.slug}`)

  redirect(`/admin/bands/${bandRow.id}?gallery_saved=1`)
}

export async function deleteBandGalleryImageAction(formData: FormData): Promise<never> {
  await requireAdminSession()

  const band_id = str(formData, 'band_id')
  const media_asset_id = str(formData, 'media_asset_id')
  if (!band_id) redirect('/admin/bands')

  const client = createAdminClient()

  const { data: bandRow } = await client
    .from('bands')
    .select('id, slug')
    .eq('id', band_id)
    .maybeSingle()

  if (!bandRow) redirect(`/admin/bands?gallery_error=gallery_band_not_found`)
  if (!media_asset_id) galleryErrorRedirect(bandRow.id, 'gallery_target_required')

  // ---- Atomare Loeschung + Neudurchnummerierung ueber die RPC
  // delete_band_gallery_image (supabase/fn_band_gallery_mutations_v2.sql,
  // CREATE OR REPLACE der urspruenglich in
  // supabase/fn_delete_band_gallery_image.sql ausgefuehrten Funktion --
  // identische Signatur, zusaetzlich Bandzeilen-Lock zu Beginn). Beide
  // Schritte laufen weiterhin in EINER Postgres-Transaktion innerhalb der
  // Funktion. Die Funktion prueft selbst Bandexistenz (GA004), Zielzeilen-
  // Existenz/Band-Zugehoerigkeit/role='gallery' (GA001-GA003) und sichert
  // die geloeschte URL fuer den Storage-Cleanup. ----
  const { data: rpcRows, error: rpcError } = await client.rpc('delete_band_gallery_image', {
    p_band_id: bandRow.id,
    p_media_asset_id: media_asset_id,
  })

  if (rpcError) galleryErrorRedirect(bandRow.id, galleryRpcErrorCode(rpcError))

  // ---- Storage-Objekt der geloeschten Zeile erst jetzt, nach
  // erfolgreicher, atomarer DB-Aenderung, und nur ohne verbleibende
  // Referenz entfernen (best effort; siehe deleteBandImageIfUnreferenced.ts) ----
  const deletedUrl = rpcRows?.[0]?.deleted_url
  if (deletedUrl) {
    await deleteBandImageIfUnreferenced(client, deletedUrl, 'gallery-image')
  }

  revalidatePath(`/admin/bands/${bandRow.id}`)
  revalidatePath(`/band/${bandRow.slug}`)

  redirect(`/admin/bands/${bandRow.id}?gallery_saved=1`)
}

const GALLERY_ALT_MAX = 150

// Speichert die Bildbeschreibung (media_assets.alt_text) eines Galeriebildes.
// Die Zeile wird ueber id UND band_id UND role='gallery' getroffen (0 Treffer
// = Fehler, nie stiller Erfolg). Leeres Feld: der beim Upload vergebene
// Standardtext "<Bandname> live" wird wiederhergestellt -- so bleibt die
// oeffentliche Ausgabe wie bisher.
export async function updateBandGalleryImageAltAction(formData: FormData): Promise<never> {
  await requireAdminSession()

  const band_id = str(formData, 'band_id')
  const media_asset_id = str(formData, 'media_asset_id')
  const altText = str(formData, 'alt_text')
  if (!band_id) redirect('/admin/bands')

  const client = createAdminClient()

  const { data: bandRow } = await client
    .from('bands')
    .select('id, slug, name')
    .eq('id', band_id)
    .maybeSingle()

  if (!bandRow) redirect(`/admin/bands?gallery_error=gallery_band_not_found`)
  if (!media_asset_id) galleryErrorRedirect(bandRow.id, 'gallery_target_required')
  if (altText.length > GALLERY_ALT_MAX) galleryErrorRedirect(bandRow.id, 'gallery_alt_too_long')

  const { data: updatedRows, error: updateError } = await client
    .from('media_assets')
    .update({ alt_text: altText === '' ? `${bandRow.name} live` : altText })
    .eq('id', media_asset_id)
    .eq('band_id', bandRow.id)
    .eq('role', 'gallery')
    .select('id')

  if (updateError) galleryErrorRedirect(bandRow.id, 'db_error')
  if (!updatedRows || updatedRows.length === 0) galleryErrorRedirect(bandRow.id, 'gallery_target_not_found')

  revalidatePath(`/admin/bands/${bandRow.id}`)
  revalidatePath(`/band/${bandRow.slug}`)

  redirect(`/admin/bands/${bandRow.id}?gallery_saved=1`)
}

export async function moveBandGalleryImageAction(formData: FormData): Promise<never> {
  await requireAdminSession()

  const band_id = str(formData, 'band_id')
  const media_asset_id = str(formData, 'media_asset_id')
  const direction = str(formData, 'direction')
  if (!band_id) redirect('/admin/bands')

  const client = createAdminClient()

  const { data: bandRow } = await client
    .from('bands')
    .select('id, slug')
    .eq('id', band_id)
    .maybeSingle()

  if (!bandRow) redirect(`/admin/bands?gallery_error=gallery_band_not_found`)
  if (!media_asset_id) galleryErrorRedirect(bandRow.id, 'gallery_target_required')
  if (direction !== 'up' && direction !== 'down') galleryErrorRedirect(bandRow.id, 'gallery_invalid_direction')

  // ---- Atomare Move-RPC: sperrt Band-, Ziel- und Nachbarzeile per FOR
  // UPDATE und tauscht ausschliesslich per UPDATE auf bereits bestaetigte,
  // existierende Zeilen -- niemals INSERT/UPSERT (siehe
  // supabase/fn_band_gallery_mutations_v2.sql). Eine zwischenzeitlich
  // geloeschte Nachbarzeile kann dadurch strukturell nicht wieder
  // eingefuegt werden. Bereits am Rand der Galerie -> die RPC liefert
  // einen sauberen No-op (kein Fehler), kein separater Codepfad noetig.
  // Der frueher hier verwendete Bulk-upsert() (insert-faehig) entfaellt
  // vollstaendig. ----
  const { error: rpcError } = await client.rpc('move_band_gallery_image', {
    p_band_id: bandRow.id,
    p_media_asset_id: media_asset_id,
    p_direction: direction,
  })

  if (rpcError) galleryErrorRedirect(bandRow.id, galleryRpcErrorCode(rpcError))

  revalidatePath(`/admin/bands/${bandRow.id}`)
  revalidatePath(`/band/${bandRow.slug}`)

  redirect(`/admin/bands/${bandRow.id}?gallery_saved=1`)
}

// ─────────────────────────────────────────
// Banddokumente (Paket 2C, Admin-Dokumentverwaltung)
//
// PDF und Cover werden bewusst in getrennten Requests hochgeladen (siehe
// replaceBandDocumentPdfAction/replaceBandDocumentCoverAction) --
// next.config.ts serverActions.bodySizeLimit (4.2mb) ist auf genau eine
// 4-MB-Datei pro Request kalibriert (identisches Muster wie Hero/
// Thumbnail/Galerie), zwei bis zu 4-MB-grosse Dateien in einem
// gemeinsamen Formular koennten dieses Limit real ueberschreiten.
//
// Direkte service_role-DML statt einer neuen RPC (bewusste Entscheidung,
// kein Stilbruch): die bestehende Paket-2A-Migration
// (supabase/band_documents_migration.sql) gewaehrt service_role bereits
// volle SELECT/INSERT/UPDATE/DELETE-Rechte auf band_documents -- eine
// neue RPC wuerde eine zusaetzliche, gegen Production auszufuehrende
// SQL-Datei erfordern, ohne dass dieses Admin-Tool die Nebenlaeufigkeits-
// /Limit-Garantien braucht, die bei der Galerie eine RPC rechtfertigen.
// Reorder verwendet zwei einzelne, ownership-geprueft gefilterte UPDATEs
// (siehe moveBandDocumentAction) statt eines DB-seitigen Zeilen-Locks --
// fuer diesen MVP akzeptiert; ein Teilfehler wird NIEMALS als Erfolg
// gemeldet (siehe dort).
// ─────────────────────────────────────────

const DOCUMENT_TITLE_MAX = 200
const DOCUMENT_AUDIENCE_LABEL_MAX = 100

function documentErrorRedirect(bandId: string, code: string): never {
  redirect(`/admin/bands/${bandId}?document_error=${code}`)
}

type DocumentTextFields = {
  audience_label: string
  title: string
  description: string | null
}

// Validiert Zielgruppe/Titel/Beschreibung gegen dieselben Grenzen wie die
// DB-CHECK-Constraints (supabase/band_documents_migration.sql). Liefert
// entweder die bereinigten Werte oder einen stabilen Fehlercode -- die DB
// bleibt die letzte Wahrheit, diese Pruefung ist nur eine fruehere,
// nutzerfreundlichere Fehlermeldung.
function validateDocumentTextFields(formData: FormData): { ok: true; data: DocumentTextFields } | { ok: false; errorCode: string } {
  const audience_label = str(formData, 'audience_label')
  const title = str(formData, 'title')
  const description = nullIfEmpty(str(formData, 'description'))

  if (!audience_label) return { ok: false, errorCode: 'document_audience_required' }
  if (audience_label.length > DOCUMENT_AUDIENCE_LABEL_MAX) return { ok: false, errorCode: 'document_audience_too_long' }
  if (!title) return { ok: false, errorCode: 'document_title_required' }
  if (title.length > DOCUMENT_TITLE_MAX) return { ok: false, errorCode: 'document_title_too_long' }

  return { ok: true, data: { audience_label, title, description } }
}

export async function createBandDocumentAction(formData: FormData): Promise<never> {
  await requireAdminSession()

  const band_id = str(formData, 'band_id')
  if (!band_id) redirect('/admin/bands')

  const client = createAdminClient()

  const { data: bandRow } = await client
    .from('bands')
    .select('id, slug')
    .eq('id', band_id)
    .maybeSingle()

  if (!bandRow) redirect(`/admin/bands?document_error=document_band_not_found`)

  const fields = validateDocumentTextFields(formData)
  if (!fields.ok) documentErrorRedirect(bandRow.id, fields.errorCode)

  // ---- 1. PDF aus dem FormData lesen und validieren ----
  const file = formData.get('document_pdf')
  if (!(file instanceof File) || file.size === 0) {
    documentErrorRedirect(bandRow.id, 'document_pdf_required')
  }

  const bytes = new Uint8Array(await file.arrayBuffer())
  const validation = validateBandDocumentPdfFile(bytes)
  if (!validation.ok) {
    documentErrorRedirect(bandRow.id, `document_pdf_${validation.errorCode}`)
  }

  // ---- 2. Naechste Sortierposition ermitteln (ans Ende anhaengen) ----
  const { data: existingDocs, error: sortLoadError } = await client
    .from('band_documents')
    .select('sort_order')
    .eq('band_id', bandRow.id)

  if (sortLoadError) documentErrorRedirect(bandRow.id, 'document_load_failed')

  const nextSortOrder = (existingDocs ?? []).reduce((max, row) => Math.max(max, row.sort_order ?? 0), -1) + 1

  // ---- 3. Upload unter neuem, eindeutigem Pfad ----
  const uniqueSuffix = crypto.randomUUID()
  const storagePath = buildBandImageStoragePath(bandRow.slug, 'document', 'pdf', uniqueSuffix)

  const { error: uploadError } = await client.storage
    .from(BAND_MEDIA_BUCKET)
    .upload(storagePath, bytes, { contentType: validation.contentType, upsert: false })

  if (uploadError) documentErrorRedirect(bandRow.id, 'document_pdf_upload_failed')

  const newUrl = client.storage.from(BAND_MEDIA_BUCKET).getPublicUrl(storagePath).data.publicUrl

  // ---- 4. Insert (Cover wird bewusst erst danach, ueber einen eigenen
  // Request, per replaceBandDocumentCoverAction nachgereicht -- siehe
  // Kommentar am Blockanfang). ----
  const { error: insertError } = await client.from('band_documents').insert({
    band_id: bandRow.id,
    audience_label: fields.data.audience_label,
    title: fields.data.title,
    description: fields.data.description,
    file_url: newUrl,
    sort_order: nextSortOrder,
  })

  if (insertError) {
    const { error: cleanupError } = await client.storage.from(BAND_MEDIA_BUCKET).remove([storagePath])
    if (cleanupError) {
      console.error(`[band-document] Cleanup nach fehlgeschlagenem Insert nicht moeglich (${storagePath}): ${cleanupError.message}`)
    }
    documentErrorRedirect(bandRow.id, 'document_db_insert_failed')
  }

  revalidatePath(`/admin/bands/${bandRow.id}`)
  revalidatePath(`/band/${bandRow.slug}`)

  redirect(`/admin/bands/${bandRow.id}?document_saved=1`)
}

export async function updateBandDocumentAction(formData: FormData): Promise<never> {
  await requireAdminSession()

  const band_id = str(formData, 'band_id')
  const document_id = str(formData, 'document_id')
  if (!band_id) redirect('/admin/bands')

  const client = createAdminClient()

  const { data: bandRow } = await client
    .from('bands')
    .select('id, slug')
    .eq('id', band_id)
    .maybeSingle()

  if (!bandRow) redirect(`/admin/bands?document_error=document_band_not_found`)
  if (!document_id) documentErrorRedirect(bandRow.id, 'document_target_required')

  const fields = validateDocumentTextFields(formData)
  if (!fields.ok) documentErrorRedirect(bandRow.id, fields.errorCode)

  // ---- Ownership-Pruefung UND Update in einem einzigen Statement: die
  // doppelte eq()-Filterung (id UND band_id) sorgt dafuer, dass ein
  // document_id, das nicht zu dieser Band gehoert, schlicht null Zeilen
  // trifft -- .select() gibt in dem Fall ein leeres Array zurueck, kein
  // Fehler. Das wird explizit von "0 Treffer" unterschieden, statt es
  // stillschweigend als Erfolg zu werten. ----
  const { data: updatedRows, error: updateError } = await client
    .from('band_documents')
    .update({
      audience_label: fields.data.audience_label,
      title: fields.data.title,
      description: fields.data.description,
    })
    .eq('id', document_id)
    .eq('band_id', bandRow.id)
    .select('id')

  if (updateError) documentErrorRedirect(bandRow.id, 'document_db_update_failed')
  if (!updatedRows || updatedRows.length === 0) documentErrorRedirect(bandRow.id, 'document_target_not_found')

  revalidatePath(`/admin/bands/${bandRow.id}`)
  revalidatePath(`/band/${bandRow.slug}`)

  redirect(`/admin/bands/${bandRow.id}?document_saved=1`)
}

export async function replaceBandDocumentPdfAction(formData: FormData): Promise<never> {
  await requireAdminSession()

  const band_id = str(formData, 'band_id')
  const document_id = str(formData, 'document_id')
  if (!band_id) redirect('/admin/bands')

  const client = createAdminClient()

  const { data: bandRow } = await client
    .from('bands')
    .select('id, slug')
    .eq('id', band_id)
    .maybeSingle()

  if (!bandRow) redirect(`/admin/bands?document_error=document_band_not_found`)
  if (!document_id) documentErrorRedirect(bandRow.id, 'document_target_required')

  // ---- Bestehende Zeile ownership-geprueft laden (fuer die alte
  // file_url, die nach erfolgreichem Ersetzen aufzuraeumen ist) ----
  const { data: existingDoc, error: loadError } = await client
    .from('band_documents')
    .select('id, file_url')
    .eq('id', document_id)
    .eq('band_id', bandRow.id)
    .maybeSingle()

  if (loadError) documentErrorRedirect(bandRow.id, 'document_load_failed')
  if (!existingDoc) documentErrorRedirect(bandRow.id, 'document_target_not_found')

  const file = formData.get('document_pdf')
  if (!(file instanceof File) || file.size === 0) {
    documentErrorRedirect(bandRow.id, 'document_pdf_required')
  }

  const bytes = new Uint8Array(await file.arrayBuffer())
  const validation = validateBandDocumentPdfFile(bytes)
  if (!validation.ok) {
    documentErrorRedirect(bandRow.id, `document_pdf_${validation.errorCode}`)
  }

  const uniqueSuffix = crypto.randomUUID()
  const storagePath = buildBandImageStoragePath(bandRow.slug, 'document', 'pdf', uniqueSuffix)

  const { error: uploadError } = await client.storage
    .from(BAND_MEDIA_BUCKET)
    .upload(storagePath, bytes, { contentType: validation.contentType, upsert: false })

  if (uploadError) documentErrorRedirect(bandRow.id, 'document_pdf_upload_failed')

  const newUrl = client.storage.from(BAND_MEDIA_BUCKET).getPublicUrl(storagePath).data.publicUrl

  const { error: updateError } = await client
    .from('band_documents')
    .update({ file_url: newUrl })
    .eq('id', existingDoc.id)
    .eq('band_id', bandRow.id)

  if (updateError) {
    const { error: cleanupError } = await client.storage.from(BAND_MEDIA_BUCKET).remove([storagePath])
    if (cleanupError) {
      console.error(`[band-document-pdf] Cleanup nach fehlgeschlagenem DB-Update nicht moeglich (${storagePath}): ${cleanupError.message}`)
    }
    documentErrorRedirect(bandRow.id, 'document_db_update_failed')
  }

  await deleteBandDocumentFileIfUnreferenced(client, existingDoc.file_url, 'document-pdf')

  revalidatePath(`/admin/bands/${bandRow.id}`)
  revalidatePath(`/band/${bandRow.slug}`)

  redirect(`/admin/bands/${bandRow.id}?document_saved=1`)
}

export async function replaceBandDocumentCoverAction(formData: FormData): Promise<never> {
  await requireAdminSession()

  const band_id = str(formData, 'band_id')
  const document_id = str(formData, 'document_id')
  if (!band_id) redirect('/admin/bands')

  const client = createAdminClient()

  const { data: bandRow } = await client
    .from('bands')
    .select('id, slug')
    .eq('id', band_id)
    .maybeSingle()

  if (!bandRow) redirect(`/admin/bands?document_error=document_band_not_found`)
  if (!document_id) documentErrorRedirect(bandRow.id, 'document_target_required')

  const { data: existingDoc, error: loadError } = await client
    .from('band_documents')
    .select('id, thumbnail_url')
    .eq('id', document_id)
    .eq('band_id', bandRow.id)
    .maybeSingle()

  if (loadError) documentErrorRedirect(bandRow.id, 'document_load_failed')
  if (!existingDoc) documentErrorRedirect(bandRow.id, 'document_target_not_found')

  const file = formData.get('document_cover')
  if (!(file instanceof File) || file.size === 0) {
    documentErrorRedirect(bandRow.id, 'document_cover_file_required')
  }

  const bytes = new Uint8Array(await file.arrayBuffer())
  // Wiederverwendung der bestehenden, rollenneutralen Bildvalidierung
  // (Magic Bytes + vollstaendiger Decode, JPEG/PNG/WebP, 4 MB) -- ohne
  // Aenderung. Sie erzwingt kein Seitenverhaeltnis, Hochformat-Cover sind
  // hier bereits uneingeschraenkt moeglich (siehe Preflight-Bericht).
  const validation = await validateBandImageFile(bytes)
  if (!validation.ok) {
    documentErrorRedirect(bandRow.id, `document_cover_${validation.errorCode}`)
  }

  const uniqueSuffix = crypto.randomUUID()
  const storagePath = buildBandImageStoragePath(bandRow.slug, 'document-cover', validation.ext, uniqueSuffix)

  const { error: uploadError } = await client.storage
    .from(BAND_MEDIA_BUCKET)
    .upload(storagePath, bytes, { contentType: validation.contentType, upsert: false })

  if (uploadError) documentErrorRedirect(bandRow.id, 'document_cover_upload_failed')

  const newUrl = client.storage.from(BAND_MEDIA_BUCKET).getPublicUrl(storagePath).data.publicUrl

  const { error: updateError } = await client
    .from('band_documents')
    .update({ thumbnail_url: newUrl })
    .eq('id', existingDoc.id)
    .eq('band_id', bandRow.id)

  if (updateError) {
    const { error: cleanupError } = await client.storage.from(BAND_MEDIA_BUCKET).remove([storagePath])
    if (cleanupError) {
      console.error(`[band-document-cover] Cleanup nach fehlgeschlagenem DB-Update nicht moeglich (${storagePath}): ${cleanupError.message}`)
    }
    documentErrorRedirect(bandRow.id, 'document_db_update_failed')
  }

  if (existingDoc.thumbnail_url) {
    await deleteBandDocumentFileIfUnreferenced(client, existingDoc.thumbnail_url, 'document-cover')
  }

  revalidatePath(`/admin/bands/${bandRow.id}`)
  revalidatePath(`/band/${bandRow.slug}`)

  redirect(`/admin/bands/${bandRow.id}?document_saved=1`)
}

export async function deleteBandDocumentAction(formData: FormData): Promise<never> {
  await requireAdminSession()

  const band_id = str(formData, 'band_id')
  const document_id = str(formData, 'document_id')
  if (!band_id) redirect('/admin/bands')

  const client = createAdminClient()

  const { data: bandRow } = await client
    .from('bands')
    .select('id, slug')
    .eq('id', band_id)
    .maybeSingle()

  if (!bandRow) redirect(`/admin/bands?document_error=document_band_not_found`)
  if (!document_id) documentErrorRedirect(bandRow.id, 'document_target_required')

  // ---- Ownership-geprueftes Delete: doppelte eq()-Filterung, .select()
  // liefert die geloeschte(n) Zeile(n) inkl. file_url/thumbnail_url fuer
  // den nachgelagerten Storage-Cleanup zurueck. Leeres Ergebnis ohne
  // Fehler bedeutet "keine passende Zeile" (falsche ID oder falsche
  // Band) -- wird explizit als Fehler behandelt. ----
  const { data: deletedRows, error: deleteError } = await client
    .from('band_documents')
    .delete()
    .eq('id', document_id)
    .eq('band_id', bandRow.id)
    .select('file_url, thumbnail_url')

  if (deleteError) documentErrorRedirect(bandRow.id, 'document_db_delete_failed')
  if (!deletedRows || deletedRows.length === 0) documentErrorRedirect(bandRow.id, 'document_target_not_found')

  const deleted = deletedRows[0]
  await deleteBandDocumentFileIfUnreferenced(client, deleted.file_url, 'document-pdf')
  if (deleted.thumbnail_url) {
    await deleteBandDocumentFileIfUnreferenced(client, deleted.thumbnail_url, 'document-cover')
  }

  revalidatePath(`/admin/bands/${bandRow.id}`)
  revalidatePath(`/band/${bandRow.slug}`)

  redirect(`/admin/bands/${bandRow.id}?document_saved=1`)
}

export async function moveBandDocumentAction(formData: FormData): Promise<never> {
  await requireAdminSession()

  const band_id = str(formData, 'band_id')
  const document_id = str(formData, 'document_id')
  const direction = str(formData, 'direction')
  if (!band_id) redirect('/admin/bands')

  const client = createAdminClient()

  const { data: bandRow } = await client
    .from('bands')
    .select('id, slug')
    .eq('id', band_id)
    .maybeSingle()

  if (!bandRow) redirect(`/admin/bands?document_error=document_band_not_found`)
  if (!document_id) documentErrorRedirect(bandRow.id, 'document_target_required')
  if (direction !== 'up' && direction !== 'down') documentErrorRedirect(bandRow.id, 'document_invalid_direction')

  // ---- Aktuelle Anzeige-Reihenfolge frisch laden (dieselbe deterministische
  // Sortierung wie das oeffentliche Frontend, siehe
  // lib/bands/bandDocumentsSort.ts) -- die Zielpositionen werden aus DIESER
  // Reihenfolge berechnet, nicht aus womoeglich veralteten Client-Daten. ----
  const { data: docs, error: loadError } = await client
    .from('band_documents')
    .select('id, sort_order, created_at')
    .eq('band_id', bandRow.id)

  if (loadError) documentErrorRedirect(bandRow.id, 'document_load_failed')

  const orderedIds = (docs ?? []).slice().sort(compareBandDocuments).map(d => d.id)
  const swap = computeBandDocumentSwap(orderedIds, document_id, direction as 'up' | 'down')

  // Bereits am Rand -> sauberer No-op, kein Fehler (identisches Verhalten
  // zur Galerie-Reorder-RPC an den Raendern).
  if (!swap) redirect(`/admin/bands/${bandRow.id}?document_saved=1`)

  // ---- Zwei einzelne, ownership-geprueft gefilterte UPDATEs (bewusst
  // keine RPC, siehe Blockkommentar oben). Xandi-Vorgabe: ein
  // Teilfehler darf NIEMALS als Erfolg gemeldet werden -- beide
  // .select('id')-Ergebnisse werden auf tatsaechlich genau 1 getroffene
  // Zeile geprueft, nicht nur auf error === null. Bei einem Fehlschlag
  // (gleich welcher der beiden Updates) kann die Reihenfolge kurzzeitig
  // inkonsistent bleiben (kein Rollback moeglich ohne RPC/Transaktion) --
  // das ist fuer diesen MVP explizit akzeptiert, wird aber niemals als
  // Erfolg dargestellt und ist beim naechsten erfolgreichen Reorder
  // selbstheilend, da dieser wieder von der frisch geladenen,
  // tatsaechlichen Reihenfolge ausgeht. ----
  const [updateA, updateB] = await Promise.all([
    client.from('band_documents').update({ sort_order: swap.aOrder }).eq('id', swap.aId).eq('band_id', bandRow.id).select('id'),
    client.from('band_documents').update({ sort_order: swap.bOrder }).eq('id', swap.bId).eq('band_id', bandRow.id).select('id'),
  ])

  const aOk = !updateA.error && (updateA.data?.length ?? 0) === 1
  const bOk = !updateB.error && (updateB.data?.length ?? 0) === 1

  if (!aOk || !bOk) documentErrorRedirect(bandRow.id, 'document_reorder_failed')

  revalidatePath(`/admin/bands/${bandRow.id}`)
  revalidatePath(`/band/${bandRow.slug}`)

  redirect(`/admin/bands/${bandRow.id}?document_saved=1`)
}

// ─────────────────────────────────────────
// Referenzverwaltung (reference_events) -- RPC public.fn_reference_event_*
//
// Schreibt ausschliesslich ueber die SECURITY DEFINER RPCs in
// supabase/fn_reference_events_admin.sql -- service_role hat bewusst
// KEINE INSERT/UPDATE/DELETE-Table-Grants auf reference_events (siehe
// supabase/reference_events_admin_read_grant.sql), nur SELECT. id+band_id
// werden bereits innerhalb jeder RPC gemeinsam geprueft (Zeilenzuordnung,
// nicht Ownership im Auth-Sinn); diese Actions mappen nur die
// resultierenden RE-Fehlercodes auf stabile String-Codes fuer die
// Fehlermeldungs-Map in page.tsx. slug fuer die Public-Revalidierung wird
// immer frisch aus der DB gelesen, nie aus einem Formularfeld.
// ─────────────────────────────────────────

const REFERENCE_EVENT_ERRCODE_TO_SLUG: Record<string, string> = {
  RE001: 'reference_event_band_not_found',
  RE002: 'reference_event_name_required',
  RE003: 'reference_event_year_out_of_range',
  RE004: 'reference_event_not_found',
  RE005: 'reference_event_wrong_band',
  RE006: 'reference_event_invalid_direction',
  RE008: 'reference_event_quote_incomplete',
  RE009: 'reference_event_quote_too_long',
}

const REFERENCE_EVENT_MESSAGE_SLUGS = new Set(Object.values(REFERENCE_EVENT_ERRCODE_TO_SLUG))

// Primaer ueber error.code (RE-ERRCODE), error.message (Slug) nur als
// Fallback, danach genereller db_error-Fallback.
function referenceEventErrorCode(error: { code?: string | null; message?: string | null }): string {
  if (error.code && REFERENCE_EVENT_ERRCODE_TO_SLUG[error.code]) return REFERENCE_EVENT_ERRCODE_TO_SLUG[error.code]
  if (error.message && REFERENCE_EVENT_MESSAGE_SLUGS.has(error.message)) return error.message
  return 'db_error'
}

function referenceEventErrorRedirect(bandId: string, code: string): never {
  redirect(`/admin/bands/${bandId}?reference_event_error=${code}`)
}

// Leeres Feld -> null (kein Jahr angegeben, bei der RPC weiterhin erlaubt).
// Nicht-numerische Eingabe wird bereits hier abgefangen -- der eigentliche
// Bereichs-Check (1900-2100) bleibt bei der RPC/DB-CHECK, hier nur die
// Format-Vorpruefung.
function parseReferenceEventYear(formData: FormData): { ok: true; value: number | null } | { ok: false } {
  const raw = str(formData, 'year')
  if (raw === '') return { ok: true, value: null }
  const n = Number(raw)
  if (!Number.isInteger(n)) return { ok: false }
  return { ok: true, value: n }
}

// Veranstalter-O-Ton: Zitat, Name, Funktion/Organisation. Alle drei leer ->
// alle null (entfernt ein vorhandenes Zitat bewusst). Das Formular sendet
// immer alle drei Felder (vorbelegt), ein anderes Feld zu aendern erhaelt das
// Zitat deshalb. Format-Vorpruefung; die RPC/DB-CHECKs sichern dasselbe ab.
function parseReferenceEventQuote(formData: FormData) {
  return parseReferenceEventQuoteInput({
    text: formData.get('quote_text') as string | null,
    author: formData.get('quote_author') as string | null,
    role: formData.get('quote_role') as string | null,
  })
}

// Nur 'hochzeit' wird uebernommen; alles andere (auch leer) -> 'sonstiges'.
function parseReferenceEventKind(formData: FormData): 'hochzeit' | 'sonstiges' {
  return str(formData, 'kind') === 'hochzeit' ? 'hochzeit' : 'sonstiges'
}

export async function createReferenceEventAction(formData: FormData): Promise<never> {
  await requireAdminSession()

  const band_id = str(formData, 'band_id')
  if (!band_id) redirect('/admin/bands')

  const client = createAdminClient()

  const { data: bandRow } = await client
    .from('bands')
    .select('id, slug')
    .eq('id', band_id)
    .maybeSingle()

  if (!bandRow) redirect(`/admin/bands?reference_event_error=reference_event_band_not_found`)

  const event_name = str(formData, 'event_name')
  const location_name = nullIfEmpty(str(formData, 'location_name'))
  const city = nullIfEmpty(str(formData, 'city'))
  const description = nullIfEmpty(str(formData, 'description'))
  const kind = parseReferenceEventKind(formData)
  const yearField = parseReferenceEventYear(formData)
  if (!yearField.ok) referenceEventErrorRedirect(bandRow.id, 'reference_event_year_out_of_range')
  const quoteField = parseReferenceEventQuote(formData)
  if (!quoteField.ok) referenceEventErrorRedirect(bandRow.id, quoteField.error)

  // Zitat-Release: ruft die Ueberladung mit p_quote_* auf (siehe
  // supabase/reference_events_quote.sql) -- die aelteren Fassungen bleiben
  // bestehen und werden von diesem Admin-Code nicht mehr aufgerufen.
  const { error } = await client.rpc('fn_reference_event_create', {
    p_band_id: bandRow.id,
    p_event_name: event_name,
    p_location_name: location_name,
    p_city: city,
    p_year: yearField.value,
    p_description: description,
    p_kind: kind,
    p_quote_text: quoteField.value.text,
    p_quote_author: quoteField.value.author,
    p_quote_role: quoteField.value.role,
  })

  if (error) referenceEventErrorRedirect(bandRow.id, referenceEventErrorCode(error))

  revalidatePath(`/admin/bands/${bandRow.id}`)
  revalidatePath(`/band/${bandRow.slug}`)

  redirect(`/admin/bands/${bandRow.id}?reference_event_saved=1`)
}

export async function updateReferenceEventAction(formData: FormData): Promise<never> {
  await requireAdminSession()

  const band_id = str(formData, 'band_id')
  const reference_event_id = str(formData, 'reference_event_id')
  if (!band_id) redirect('/admin/bands')

  const client = createAdminClient()

  const { data: bandRow } = await client
    .from('bands')
    .select('id, slug')
    .eq('id', band_id)
    .maybeSingle()

  if (!bandRow) redirect(`/admin/bands?reference_event_error=reference_event_band_not_found`)
  if (!reference_event_id) referenceEventErrorRedirect(bandRow.id, 'reference_event_not_found')

  const event_name = str(formData, 'event_name')
  const location_name = nullIfEmpty(str(formData, 'location_name'))
  const city = nullIfEmpty(str(formData, 'city'))
  const description = nullIfEmpty(str(formData, 'description'))
  const kind = parseReferenceEventKind(formData)
  const yearField = parseReferenceEventYear(formData)
  if (!yearField.ok) referenceEventErrorRedirect(bandRow.id, 'reference_event_year_out_of_range')
  const quoteField = parseReferenceEventQuote(formData)
  if (!quoteField.ok) referenceEventErrorRedirect(bandRow.id, quoteField.error)

  // Zitat-Release: ruft die Ueberladung mit p_quote_* auf (siehe
  // supabase/reference_events_quote.sql) -- die aelteren Fassungen bleiben
  // bestehen und werden von diesem Admin-Code nicht mehr aufgerufen.
  const { error } = await client.rpc('fn_reference_event_update', {
    p_id: reference_event_id,
    p_band_id: bandRow.id,
    p_event_name: event_name,
    p_location_name: location_name,
    p_city: city,
    p_year: yearField.value,
    p_description: description,
    p_kind: kind,
    p_quote_text: quoteField.value.text,
    p_quote_author: quoteField.value.author,
    p_quote_role: quoteField.value.role,
  })

  if (error) referenceEventErrorRedirect(bandRow.id, referenceEventErrorCode(error))

  revalidatePath(`/admin/bands/${bandRow.id}`)
  revalidatePath(`/band/${bandRow.slug}`)

  redirect(`/admin/bands/${bandRow.id}?reference_event_saved=1`)
}

export async function deleteReferenceEventAction(formData: FormData): Promise<never> {
  await requireAdminSession()

  const band_id = str(formData, 'band_id')
  const reference_event_id = str(formData, 'reference_event_id')
  if (!band_id) redirect('/admin/bands')

  const client = createAdminClient()

  const { data: bandRow } = await client
    .from('bands')
    .select('id, slug')
    .eq('id', band_id)
    .maybeSingle()

  if (!bandRow) redirect(`/admin/bands?reference_event_error=reference_event_band_not_found`)
  if (!reference_event_id) referenceEventErrorRedirect(bandRow.id, 'reference_event_not_found')

  const { error } = await client.rpc('fn_reference_event_delete', {
    p_id: reference_event_id,
    p_band_id: bandRow.id,
  })

  if (error) referenceEventErrorRedirect(bandRow.id, referenceEventErrorCode(error))

  revalidatePath(`/admin/bands/${bandRow.id}`)
  revalidatePath(`/band/${bandRow.slug}`)

  redirect(`/admin/bands/${bandRow.id}?reference_event_saved=1`)
}

export async function moveReferenceEventAction(formData: FormData): Promise<never> {
  await requireAdminSession()

  const band_id = str(formData, 'band_id')
  const reference_event_id = str(formData, 'reference_event_id')
  const direction = str(formData, 'direction')
  if (!band_id) redirect('/admin/bands')

  const client = createAdminClient()

  const { data: bandRow } = await client
    .from('bands')
    .select('id, slug')
    .eq('id', band_id)
    .maybeSingle()

  if (!bandRow) redirect(`/admin/bands?reference_event_error=reference_event_band_not_found`)
  if (!reference_event_id) referenceEventErrorRedirect(bandRow.id, 'reference_event_not_found')
  if (direction !== 'up' && direction !== 'down') referenceEventErrorRedirect(bandRow.id, 'reference_event_invalid_direction')

  const { error } = await client.rpc('fn_reference_event_move', {
    p_id: reference_event_id,
    p_band_id: bandRow.id,
    p_direction: direction,
  })

  if (error) referenceEventErrorRedirect(bandRow.id, referenceEventErrorCode(error))

  revalidatePath(`/admin/bands/${bandRow.id}`)
  revalidatePath(`/band/${bandRow.slug}`)

  redirect(`/admin/bands/${bandRow.id}?reference_event_saved=1`)
}
