import type { ReferenceEvent, ReferenceEventQuote } from '../types/band.ts';

// Veranstalter-O-Ton einer Referenz (Spalten quote_text, quote_author,
// quote_role auf public.reference_events). Reine Logik, bewusst ausserhalb der
// JSX-Komponenten, damit sie per node:test pruefbar ist.

export const QUOTE_TEXT_MAX = 800;
export const QUOTE_AUTHOR_MAX = 200;
export const QUOTE_ROLE_MAX = 200;

// Aeusserer Leerraum faellt weg, Zeilenumbrueche im Inneren bleiben erhalten
// (CRLF -> LF). Reiner Leerraum gilt als leer. Spiegelt die RPC-Normalisierung.
function cleanQuoteText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const t = value.replace(/\r\n/g, '\n').replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');
  return t === '' ? undefined : t;
}

// Name/Funktion sind einzeilig: Leerraum wird zu einem Leerzeichen.
function cleanQuoteLine(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const t = value.replace(/\s+/g, ' ').trim();
  return t === '' ? undefined : t;
}

// Lesepfad (DB-Zeile -> oeffentliches View-Model): Der Block erscheint nur mit
// Zitattext UND Name; die Funktion/Organisation nur zusammen mit beiden.
export function normalizeReferenceEventQuote(row: {
  quote_text?: unknown;
  quote_author?: unknown;
  quote_role?: unknown;
}): ReferenceEventQuote | undefined {
  const text = cleanQuoteText(row.quote_text);
  const author = cleanQuoteLine(row.quote_author);
  if (!text || !author) return undefined;
  const role = cleanQuoteLine(row.quote_role);
  return role ? { text, author, role } : { text, author };
}

export type ReferenceEventQuoteInputError =
  | 'reference_event_quote_incomplete'
  | 'reference_event_quote_too_long';

// Schreibpfad (Admin-Formular -> RPC-Parameter). Alle drei leer -> alle null,
// das entfernt ein vorhandenes Zitat bewusst vollstaendig.
export function parseReferenceEventQuoteInput(input: {
  text?: string | null;
  author?: string | null;
  role?: string | null;
}):
  | { ok: true; value: { text: string | null; author: string | null; role: string | null } }
  | { ok: false; error: ReferenceEventQuoteInputError } {
  const text = cleanQuoteText(input.text) ?? null;
  const author = cleanQuoteLine(input.author) ?? null;
  const role = cleanQuoteLine(input.role) ?? null;

  if ((text === null) !== (author === null) || (role !== null && text === null)) {
    return { ok: false, error: 'reference_event_quote_incomplete' };
  }
  if (
    (text?.length ?? 0) > QUOTE_TEXT_MAX ||
    (author?.length ?? 0) > QUOTE_AUTHOR_MAX ||
    (role?.length ?? 0) > QUOTE_ROLE_MAX
  ) {
    return { ok: false, error: 'reference_event_quote_too_long' };
  }
  return { ok: true, value: { text, author, role } };
}

// Hochzeitsblock: Referenzen mit Art "hochzeit" und Zitat, in Admin-Reihenfolge.
// label = Bezug des Zitats (Location/Ort, sonst Name der Referenz).
export function weddingReferenceQuotes(
  events: ReferenceEvent[],
): { label: string; quote: ReferenceEventQuote }[] {
  const out: { label: string; quote: ReferenceEventQuote }[] = [];
  for (const ev of events) {
    if (ev.kind !== 'hochzeit' || !ev.quote) continue;
    const place = [ev.venue, ev.city].filter(Boolean).join(', ');
    out.push({ label: place || ev.eventName, quote: ev.quote });
  }
  return out;
}
