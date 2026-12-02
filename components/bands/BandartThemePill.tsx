import Link from 'next/link';
import type { BandartThemeLink } from '@/lib/bands/bandartThemeLink';

// Hinweis auf die Themenseite einer Bandart (z. B. "Volksmusik in Bayern →").
// Darstellung wie die Pills "Nach Region" auf den Anlassseiten
// (app/veranstaltung/[slug]/page.tsx): kleine graue Grossbuchstaben-Ueberschrift
// und eine weisse Pill mit Pfeil; Klassen von dort uebernommen. Mit
// showHeading=false nur die Pill (Reiter "Inspirationen fuer dein Event").
export default function BandartThemePill({
  link,
  showHeading = true,
  className = '',
}: {
  link: BandartThemeLink;
  showHeading?: boolean;
  className?: string;
}) {
  return (
    <nav
      aria-label={showHeading ? 'Mehr zum Thema' : link.label}
      className={`flex flex-wrap items-center gap-x-3 gap-y-2 ${className}`}
    >
      {showHeading && (
        <span className="text-xs font-semibold uppercase tracking-wider text-pl-text-muted">
          Mehr zum Thema
        </span>
      )}
      <Link
        href={link.href}
        className="inline-flex min-h-11 items-center gap-2 px-5 rounded-full bg-pl-elevated border border-pl-soft
                   text-sm font-semibold text-pl-text hover:border-pl-accent hover:text-pl-accent
                   motion-safe:transition-colors focus-visible:outline-2 focus-visible:outline-offset-2
                   focus-visible:outline-pl-accent"
      >
        {link.label}
        <span aria-hidden="true">→</span>
      </Link>
    </nav>
  );
}
