import Image from 'next/image';
import { Button } from '@/components/ui/Button';

// Persoenlicher Hilfeblock in der Bandliste (BandExplorer). Text bewusst fest
// und auf allen Seiten gleich. Das Quellbild ist ein Querformat-Foto; die
// Objektposition haelt das Gesicht im runden Ausschnitt sichtbar.
// Mobil: Portrait + Ueberschrift in einer Zeile, Text und Button darunter.
export default function BandSearchHelp() {
  return (
    <aside
      aria-labelledby="bandsuche-hilfe-titel"
      className="col-span-full rounded-2xl border border-pl-soft bg-pl-elevated p-5 sm:p-6
                 grid grid-cols-[auto_1fr] items-center sm:items-start gap-x-4 sm:gap-x-5 gap-y-3"
    >
      <div className="relative size-14 sm:size-[72px] sm:row-span-4 shrink-0 overflow-hidden rounded-full">
        <Image
          src="/images/alexander-dressler.webp"
          alt="Alex von proudleut"
          fill
          sizes="72px"
          className="object-cover object-[92%_25%]"
        />
      </div>
      <h2 id="bandsuche-hilfe-titel" className="text-lg sm:text-xl font-semibold text-pl-text leading-snug">
        Soll ich dir bei der Bandsuche helfen?
      </h2>
      <p className="col-span-2 sm:col-span-1 sm:col-start-2 text-base leading-relaxed text-pl-text-muted max-w-[60ch]">
        Erzähl mir kurz, was du vorhast. Anlass, Ort, ungefährer Termin und Gästezahl helfen mir
        schon weiter. Ich schau, welche Bands dazu passen könnten.
      </p>
      <p className="col-span-2 sm:col-span-1 sm:col-start-2 text-sm text-pl-text-hint">
        Alex von proudleut
      </p>
      <div className="col-span-2 sm:col-span-1 sm:col-start-2">
        <Button
          href="/kontakt#formular-anker"
          className="inline-flex w-full sm:w-auto min-h-11 items-center justify-center px-7 py-3 rounded-full bg-pl-accent text-pl-on-accent font-semibold hover:bg-pl-accent-hover motion-safe:transition-colors"
        >
          Schreib mir
        </Button>
      </div>
    </aside>
  );
}
