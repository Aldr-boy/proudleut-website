import Image from 'next/image';
import Link from 'next/link';
import type { ThemePageLink } from '@/lib/content/themePages';

// Bildkartenblock "Passt auch dazu" am Ende einer Themenseite. Die Karten
// kommen fertig aus getThemeSuggestions (lib/content/themePages.ts): nur
// sichtbare Ziele, in der hinterlegten Reihenfolge. Ohne Karte entfaellt der
// ganze Block. Server Component, die Links stehen im ausgelieferten HTML.
export default function ThemeRecommendations({ items }: { items: ThemePageLink[] }) {
  if (items.length === 0) return null;

  return (
    <section className="bg-pl-paper py-16 md:py-24 px-4 sm:px-6" aria-labelledby="passt-auch-dazu-h2">
      <div className="pl-container-shell">
        <h2 id="passt-auch-dazu-h2" className="text-2xl md:text-3xl font-bold text-pl-text mb-8">
          Passt auch dazu
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {items.map((item) => (
            <Link
              key={item.key}
              href={item.path}
              className="group flex flex-col overflow-hidden rounded-xl border border-pl-soft bg-pl-elevated shadow-pl-photo
                         hover:border-pl-accent motion-safe:transition-colors
                         focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pl-accent"
            >
              <span className="relative block aspect-[3/2] w-full overflow-hidden bg-pl-stage">
                <Image
                  src={item.card.imageSrc}
                  alt={item.card.imageAlt}
                  fill
                  sizes="(min-width: 1024px) 360px, (min-width: 640px) 50vw, 100vw"
                  className="object-cover motion-safe:transition-transform motion-safe:duration-200 motion-safe:group-hover:scale-[1.03]"
                />
              </span>
              <span className="flex flex-1 flex-col gap-1 p-5">
                <span className="text-xl font-extrabold tracking-[-0.01em] text-pl-text leading-snug">
                  {item.title}
                </span>
                <span className="text-sm text-pl-text-muted leading-relaxed">{item.card.text}</span>
                <span className="mt-2 text-sm font-semibold text-pl-accent-deep" aria-hidden="true">
                  Ansehen →
                </span>
              </span>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
