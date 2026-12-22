import { trackEvent } from 'fathom-client'

// Fathom-Ereignisse zur Bandvorstellung auf /fuer-bands. Fathom-Ereignisnamen
// sind nicht aenderbar und nicht loeschbar -- deshalb bewusst starr. Es wird
// ausschliesslich der Ereignisname uebergeben: keine Bandnamen, Mailadressen
// oder sonstigen Formulardaten.
export const BAND_INTRO_STARTED = 'band_intro_started'
export const BAND_INTRO_SENT = 'band_intro_sent'

// Sendet nur, wenn Fathom geladen ist (Gating allein in app/layout.tsx: nur
// Produktion auf der Hauptdomain). Ein Messfehler darf nie etwas blockieren.
export function trackBandIntroEvent(eventName: string): void {
  try {
    trackEvent(eventName)
  } catch {
    // Messung ist optional
  }
}
