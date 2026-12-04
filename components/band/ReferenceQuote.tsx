import type { ReferenceEventQuote } from '@/lib/types/band';

// Veranstalter-O-Ton unter einer Referenz (BandReferenceEvents.tsx und
// Hochzeitsblock). Dezent: Zitat kursiv, Zuschreibung klein darunter; die
// Funktion/Organisation steht nur, wenn sie gepflegt ist. Zeilenumbrueche im
// Zitat bleiben sichtbar. Bewusst ohne Bewertungs-Markup (kein Structured Data).
export function ReferenceQuote({ quote }: { quote: ReferenceEventQuote }) {
  return (
    <figure className="mt-2 border-l-2 border-pl-soft pl-3">
      <blockquote className="font-serif italic text-sm leading-relaxed text-pl-text whitespace-pre-line">
        „{quote.text}“
      </blockquote>
      <figcaption className="mt-1 text-xs text-pl-text-muted">
        {quote.author}
        {quote.role ? `, ${quote.role}` : ''}
      </figcaption>
    </figure>
  );
}
