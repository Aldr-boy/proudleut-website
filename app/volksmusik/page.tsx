import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { getAllBandsFromSupabase } from '@/lib/supabase/queries';
import { normalizeBandFromSupabase } from '@/lib/supabase/normalizeBand';
import BandCard from '@/components/BandCard';
import ThemeRecommendations from '@/components/ThemeRecommendations';
import { getThemeSuggestions } from '@/lib/content/themePages';
import { Button } from '@/components/ui/Button';
import { TrackedExternalLink } from '@/components/analytics/TrackedExternalLink';
import { toEventSlug } from '@/lib/analytics/outboundEventName';
import { DEFAULT_SOCIAL_IMAGE } from '@/lib/seo/metadata';
import { safeJsonLdString } from '@/lib/seo/jsonLd';
import {
  VOLKSMUSIK_ALL_BANDS_LABEL,
  VOLKSMUSIK_ALL_BANDS_URL,
  VOLKSMUSIK_MIN_BANDS,
  buildVolksmusikJsonLd,
  countVolksmusikBands,
  resolveVolksmusikGroups,
  uniqueVolksmusikSlugs,
  volksmusikAnfrage,
  volksmusikAnlassHeading,
  volksmusikBesetzungen,
  volksmusikFaq,
  volksmusikHero,
  volksmusikMeta,
  volksmusikSections,
  volksmusikSteps,
  volksmusikThanks,
  type RichText,
} from '@/lib/content/volksmusik';

export const revalidate = 300;

const BTN_PRIMARY =
  'inline-flex items-center justify-center px-7 py-3.5 rounded-full bg-pl-accent text-pl-on-accent text-base font-semibold hover:bg-pl-accent-hover motion-safe:transition-colors';
const BTN_SECONDARY_ON_STAGE =
  'inline-flex items-center justify-center px-6 py-3.5 rounded-full border border-pl-on-stage-muted text-pl-on-stage text-base font-semibold hover:border-pl-accent-light hover:bg-pl-stage-elevated motion-safe:transition-colors';
const TEXT_LINK =
  'text-pl-accent-deep underline underline-offset-2 hover:text-pl-accent motion-safe:transition-colors';

// Nur Bands der Auswahl, die aktuell aktiv sind (gleiche Quelle wie
// Bandseiten und Sitemap) -- eine inaktive Band wird nicht angezeigt.
async function loadRows() {
  const { data, error } = await getAllBandsFromSupabase();
  if (error) throw error;
  return data ?? [];
}

function activeSlugsOf(rows: Array<{ slug?: string | null }>) {
  return new Set(rows.map((b) => b.slug).filter((s): s is string => !!s));
}

export async function generateMetadata(): Promise<Metadata> {
  const rows = await loadRows();
  const count = countVolksmusikBands(resolveVolksmusikGroups(activeSlugsOf(rows)));
  const indexable = count >= VOLKSMUSIK_MIN_BANDS;
  const { title, description, canonical } = volksmusikMeta;

  return {
    // absolute: der Titel enthält "| proudleut" bereits, das Layout-Template
    // soll ihn nicht ein zweites Mal anhängen.
    title: { absolute: title },
    description,
    alternates: { canonical },
    ...(indexable ? {} : { robots: { index: false, follow: true } }),
    openGraph: {
      title,
      description,
      url: canonical,
      type: 'website',
      images: [DEFAULT_SOCIAL_IMAGE],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [DEFAULT_SOCIAL_IMAGE.url],
    },
  };
}

function Rich({ parts }: { parts: RichText }) {
  return (
    <>
      {parts.map((part, i) => {
        if (typeof part === 'string') return <span key={i}>{part}</span>;
        if (!part.href) return <span key={i}>{part.text}</span>;
        if (part.external) {
          return (
            <TrackedExternalLink
              key={i}
              href={part.href}
              eventName={`seite volksmusik ${toEventSlug(part.text)}`}
              className={TEXT_LINK}
            >
              {part.text}
            </TrackedExternalLink>
          );
        }
        return (
          <Link key={i} href={part.href} className={TEXT_LINK}>
            {part.text}
          </Link>
        );
      })}
    </>
  );
}

export default async function VolksmusikPage() {
  const rows = await loadRows();
  const groups = resolveVolksmusikGroups(activeSlugsOf(rows));
  const groupById = new Map(groups.map((g) => [g.id, g] as const));
  const bandBySlug = new Map(
    rows.map((row) => [row.slug as string, normalizeBandFromSupabase(row)] as const)
  );
  const hero = volksmusikHero;
  const suggestions = getThemeSuggestions('volksmusik', activeSlugsOf(rows));
  // Bildlink: bandBySlug enthält alle aktiven Bands (nicht nur die Seitenauswahl).
  const featuredBand = hero.featuredBandSlug ? bandBySlug.get(hero.featuredBandSlug) : undefined;

  const jsonLdBands = uniqueVolksmusikSlugs(groups).flatMap((slug) => {
    const band = bandBySlug.get(slug);
    return band ? [{ slug, name: band.name }] : [];
  });
  const jsonLd = buildVolksmusikJsonLd(jsonLdBands);

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLdString(jsonLd) }} />

      {/* Kopf wie auf den Themenseiten (Festzelt Bayern, Hochzeit Oberpfalz):
          Vollbild-Foto, dunkle Abdeckung (links stark, rechts schwach), rechts
          die Box "So läuft's". Am Handy deckt das Foto die oberen 60 % der
          Bildschirmhöhe und läuft nach unten in die Bühnenfarbe aus. Das
          Gruppenfoto zeigt sechs Musiker über die ganze Breite: am Handy wird
          mittig ausgeschnitten (object-position 50 %), am Desktop liegt der
          Fokus tief (70 %), damit die Musiker und nicht der Balkon im Bild
          bleiben. Bildnachweis unter der Box. */}
      <section className="relative overflow-hidden bg-pl-stage min-h-screen min-h-svh flex flex-col justify-end" aria-labelledby="volksmusik-h1">
        <div className="absolute inset-x-0 top-0 h-[60svh] md:inset-0 md:h-auto">
          <Image
            src={hero.imageSrc}
            alt={hero.imageAlt}
            fill
            priority
            quality={75}
            sizes="100vw"
            className="object-cover object-[50%_40%] md:object-[center_70%]"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-pl-stage/10 via-pl-stage/10 via-45% to-pl-stage md:hidden" />
        </div>
        <div
          className="absolute inset-0 pointer-events-none hidden md:block"
          style={{
            background:
              'linear-gradient(to right, rgba(18,16,26,0.92) 0%, rgba(18,16,26,0.7) 45%, rgba(18,16,26,0.3) 100%)',
          }}
        />
        <div className="relative z-10 w-full pl-container-shell px-4 sm:px-6 pt-[50svh] md:pt-36 pb-12 md:pb-20">
          <div className="grid grid-cols-1 lg:grid-cols-[1.35fr_1fr] gap-10 lg:gap-16 items-end">
            <div className="max-w-[640px]">
              <h1
                id="volksmusik-h1"
                className="text-4xl md:text-5xl font-extrabold tracking-tight text-pl-on-stage leading-tight"
                style={{ textShadow: '0 2px 24px rgba(18,16,26,0.6)' }}
              >
                {hero.headline}
              </h1>
              <p className="mt-4 text-pl-accent-light text-sm font-medium tracking-wider uppercase">
                {hero.audience}
              </p>
              <p className="pl-photo-copy mt-5 text-base md:text-lg leading-relaxed">{hero.intro}</p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Button href="#bands" className={BTN_PRIMARY}>
                  {hero.primaryButton}
                </Button>
                <Button href={VOLKSMUSIK_ALL_BANDS_URL} className={BTN_SECONDARY_ON_STAGE}>
                  {VOLKSMUSIK_ALL_BANDS_LABEL}
                </Button>
              </div>
            </div>
            <div>
              <div className="rounded-xl border border-pl-stage-divider bg-pl-stage-elevated/90 p-6 md:p-7">
                <p className="text-xs font-semibold tracking-widest text-pl-on-stage-muted mb-5">
                  {volksmusikSteps.title}
                </p>
                <ol className="space-y-4">
                  {volksmusikSteps.items.map((step, i) => (
                    <li key={step} className="flex items-start gap-4">
                      <span
                        aria-hidden="true"
                        className="shrink-0 w-7 h-7 rounded-full border border-pl-accent-light text-pl-accent-light text-sm font-semibold flex items-center justify-center"
                      >
                        {i + 1}
                      </span>
                      <span className="text-pl-on-stage leading-relaxed">{step}</span>
                    </li>
                  ))}
                </ol>
              </div>
              {featuredBand ? (
                // Ganze Unterschrift ist der Link (wie auf der Hochzeitsseite). Oben/unten
                // Padding mit gleich großem Negativrand vergrößert die Tippfläche (>= 44 px),
                // ohne Text oder Layout zu verschieben.
                <Link
                  href={`/band/${featuredBand.slug}`}
                  className="block pt-3 pb-5 -mb-5 font-mono text-[11px] font-normal leading-snug text-pl-on-stage/70 hover:text-pl-on-stage hover:underline underline-offset-2 active:text-pl-on-stage active:underline motion-safe:transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pl-accent-light"
                  style={{ textShadow: '0 1px 8px rgba(18,16,26,0.6)' }}
                >
                  {hero.caption}
                </Link>
              ) : (
                <p
                  className="mt-3 font-mono text-[11px] font-normal leading-snug text-pl-on-stage/70"
                  style={{ textShadow: '0 1px 8px rgba(18,16,26,0.6)' }}
                >
                  {hero.caption}
                </p>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Anlässe mit Text; Bandkarten direkt unter dem jeweiligen Abschnitt */}
      <section id="bands" className="bg-pl-canvas py-16 md:py-24 px-4 sm:px-6 scroll-mt-24">
        <div className="pl-container-shell">
          <h2 className="text-2xl md:text-3xl font-bold text-pl-text mb-10 max-w-[820px]">
            {volksmusikAnlassHeading}
          </h2>
          {volksmusikSections.map((section, si) => {
            const group = groupById.get(section.id);
            return (
              <div key={section.id} id={section.id} className={`scroll-mt-24 ${si > 0 ? 'mt-14 md:mt-16' : ''}`}>
                <h3 className="text-xl md:text-2xl font-bold text-pl-text mb-3">{section.heading}</h3>
                <div className="space-y-4 max-w-[820px]">
                  {section.paragraphs.map((parts, pi) => (
                    <p key={pi} className="text-pl-text-muted leading-relaxed">
                      <Rich parts={parts} />
                    </p>
                  ))}
                </div>
                {group && (
                  <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-6">
                    {group.bands.map((entry, bi) => {
                      const band = bandBySlug.get(entry.slug);
                      if (!band) return null;
                      return (
                        // Eine Gruppe kann in mehreren Abschnitten stehen: Key nur je Abschnitt eindeutig.
                        <div key={`${group.id}-${entry.slug}`}>
                          <BandCard band={band} priority={si === 0 && bi < 3} showMerkButton />
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Besetzungen kurz erklärt */}
      <section className="bg-pl-paper py-16 md:py-24 px-4 sm:px-6">
        <div className="pl-container-shell">
          <div className="max-w-[820px]">
            <h2 className="text-2xl md:text-3xl font-bold text-pl-text mb-4">{volksmusikBesetzungen.heading}</h2>
            <p className="text-pl-text-muted leading-relaxed">{volksmusikBesetzungen.intro}</p>
            <ul className="mt-5 list-disc pl-6 space-y-3 text-pl-text-muted leading-relaxed">
              {volksmusikBesetzungen.items.map((item) => (
                <li key={item.term}>
                  <strong className="font-semibold text-pl-text">{item.term}:</strong> {item.text}
                </li>
              ))}
            </ul>
            <p className="mt-6 text-pl-text-muted leading-relaxed">{volksmusikBesetzungen.outro}</p>
          </div>
        </div>
      </section>

      {/* Worauf bei der Anfrage achten */}
      <section className="bg-pl-canvas py-16 md:py-24 px-4 sm:px-6">
        <div className="pl-container-shell">
          <div className="max-w-[820px]">
            <h2 className="text-2xl md:text-3xl font-bold text-pl-text mb-4">{volksmusikAnfrage.heading}</h2>
            <p className="text-pl-text-muted leading-relaxed">{volksmusikAnfrage.intro}</p>
            <ul className="mt-5 list-disc pl-6 space-y-2 text-pl-text-muted leading-relaxed">
              {volksmusikAnfrage.items.map((item) => (
                <li key={item.term}>
                  <strong className="font-semibold text-pl-text">{item.term}</strong>
                  {item.text}
                </li>
              ))}
            </ul>
            <p className="mt-6 text-pl-text-muted leading-relaxed">{volksmusikAnfrage.outro}</p>
          </div>
        </div>
      </section>

      {/* Häufige Fragen: aufklappbar, Antworten stehen im HTML */}
      <section className="bg-pl-paper py-16 md:py-24 px-4 sm:px-6">
        <div className="pl-container-shell">
          <div className="max-w-[820px]">
            <h2 className="text-2xl md:text-3xl font-bold text-pl-text mb-6">{volksmusikFaq.heading}</h2>
            <div className="divide-y divide-[var(--pl-border-medium)]">
              {volksmusikFaq.items.map((faq) => (
                <details key={faq.question} className="group py-1">
                  <summary className="flex items-center justify-between gap-4 py-4 cursor-pointer list-none [&::-webkit-details-marker]:hidden [&::marker]:hidden text-pl-text font-medium hover:text-pl-accent motion-safe:transition-colors select-none">
                    <span>{faq.question}</span>
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                      className="w-4 h-4 shrink-0 text-pl-text-muted motion-safe:transition-transform group-open:rotate-180"
                    >
                      <path d="M6 9l6 6 6-6" />
                    </svg>
                  </summary>
                  <div className="pb-5 text-pl-text-muted leading-relaxed">
                    <Rich parts={faq.answer} />
                  </div>
                </details>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Danke */}
      <section className="bg-pl-canvas py-16 md:py-24 px-4 sm:px-6">
        <div className="pl-container-shell">
          <div className="max-w-[820px]">
            <h2 className="text-2xl md:text-3xl font-bold text-pl-text mb-4">{volksmusikThanks.heading}</h2>
            <p className="text-pl-text-muted leading-relaxed">
              <Rich parts={volksmusikThanks.text} />
            </p>
          </div>
        </div>
      </section>

      {/* Empfehlungen auf andere Themenseiten, nur sichtbare Ziele (lib/content/themePages.ts) */}
      <ThemeRecommendations items={suggestions} />
    </>
  );
}
