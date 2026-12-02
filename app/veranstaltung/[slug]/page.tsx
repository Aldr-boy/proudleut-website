import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { getAllBandsFromSupabase } from '@/lib/supabase/queries';
import { normalizeBandFromSupabase } from '@/lib/supabase/normalizeBand';
import { CATEGORIES, bandMatchesCategorySB, getCategoryBySlug, getRelatedCategories } from '@/lib/categories';
import BandExplorer from '@/components/bands/BandExplorer';
import { BandFinderPageHead } from '@/components/bands/BandFinderPageHead';
import { getBandRegionBucket, REGION_ORDER } from '@/lib/regions';
import { fetchEventCategoryHero } from '@/sanity/lib/fetchEventCategoryHero';
import { urlFor } from '@/sanity/lib/image';
import { absoluteUrl, isAbsoluteHttpsUrl, DEFAULT_SOCIAL_IMAGE } from '@/lib/seo/metadata';
import { getBandFinderThemeImages } from '@/lib/bands/bandFinderThemeImages';
import { getBandartThemeLinks, getPublishedThemePagesForOccasion } from '@/lib/content/themePages';
import { getOccasionEditorial } from '@/lib/content/occasionEditorial';
import OccasionEditorial from '@/components/OccasionEditorial';

export const revalidate = 300;

type Props = {
  params: Promise<{ slug: string }>;
};

export async function generateStaticParams() {
  return CATEGORIES.map((c) => ({ slug: c.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const category = getCategoryBySlug(slug);
  if (!category) return {};

  const canonicalUrl = absoluteUrl(`/veranstaltung/${category.slug}`);
  const h1 = category.h1Title ?? category.title;

  // Titelregel Paket 1: seoTitle wird fuer openGraph.title/twitter.title
  // unveraendert uebernommen (auch mit dem bekannten "– proudleut.com"-
  // Anteil einzelner Kategorien) -- die Korrektur des doppelten normalen
  // <title>-Suffix ist ausdruecklich Paket 3, kein Teil dieses Auftrags.
  const socialTitle = category.seoTitle;
  const socialDescription = category.seoDescription;

  const heroData = await fetchEventCategoryHero(slug);
  const heroImageUrl = heroData
    ? urlFor(heroData.heroImage).width(1200).height(630).url()
    : undefined;
  const socialImage = isAbsoluteHttpsUrl(heroImageUrl)
    ? {
        url: heroImageUrl,
        alt: heroData?.heroImageAlt ?? h1,
        width: 1200,
        height: 630,
      }
    : DEFAULT_SOCIAL_IMAGE;

  return {
    title: category.pageTitle ?? category.seoTitle,
    description: category.pageDescription ?? category.seoDescription,
    alternates: { canonical: canonicalUrl },
    openGraph: {
      title: socialTitle,
      description: socialDescription,
      url: canonicalUrl,
      type: 'website',
      images: [socialImage],
    },
    twitter: {
      card: 'summary_large_image',
      title: socialTitle,
      description: socialDescription,
      images: [socialImage.url],
    },
  };
}

export default async function VeranstaltungPage({ params }: Props) {
  const { slug } = await params;
  const category = getCategoryBySlug(slug);
  if (!category) notFound();

  const [bandsResult, heroData, themeImages] = await Promise.all([
    getAllBandsFromSupabase(),
    fetchEventCategoryHero(slug),
    getBandFinderThemeImages(),
  ]);
  if (bandsResult.error) throw bandsResult.error;
  const allBands = (bandsResult.data ?? []).map(normalizeBandFromSupabase);

  const bands = allBands.filter((b) => bandMatchesCategorySB(b, category));
  const related = getRelatedCategories(slug);
  // Regionsoptionen fuer den eingebetteten BandExplorer, identisches
  // Prinzip wie app/bands/page.tsx: nur Regionen mit tatsaechlichem
  // Treffer innerhalb der bereits anlassgefilterten Grundmenge.
  const regions = REGION_ORDER.filter((r) => bands.some((b) => getBandRegionBucket(b) === r));

  // Collections dieses Anlasses (gleiche Quelle und Veroeffentlichungsregel
  // wie Sitemap und Bandseiten); getAllBandsFromSupabase liefert nur aktive Bands.
  const activeSlugs = new Set(allBands.map((b) => b.slug));
  const collections = getPublishedThemePagesForOccasion(slug, activeSlugs);
  // Dieselbe Link-Logik wie auf /bands: Bandart -> Themenseite (z. B. Volksmusik).
  const bandartLinks = getBandartThemeLinks(activeSlugs);

  const editorial = getOccasionEditorial(slug);
  const h1 = category.h1Title ?? category.title;
  const subtitleText = heroData?.subtitle ?? category.description ?? null;

  return (
    <>
      {/* Kompakter Suchkopf (Auftrag "Bandfinder-Redesign") ersetzt den
          bisherigen grossen Bild-Hero mit Sanity-eventCategoryHero-
          Hintergrundbild. heroData wird weiterhin fuer den Untertiteltext
          (subtitleText) genutzt -- nur die Hintergrundbild-Darstellung
          selbst entfaellt, keine Inhalte gehen verloren. */}
      <section className="bg-pl-canvas pb-16 px-0">
        <BandFinderPageHead
          h1={h1}
          intro={subtitleText}
          backHref="/bands"
          backLabel="← Zurück zur Bandübersicht"
        />
        {collections.length > 0 && (
          // Direkt unter dem Seitenkopf statt hinter dem langen Bandraster;
          // gleicher Hintergrund wie der Kopf, damit kein Bruch entsteht.
          <div className="bg-pl-paper">
            <nav
              aria-label="Nach Region"
              className="pl-container-shell px-4 sm:px-6 pb-5 flex flex-wrap items-center gap-x-3 gap-y-2"
            >
              <span className="text-xs font-semibold uppercase tracking-wider text-pl-text-muted">
                Nach Region
              </span>
              {collections.map((c) => (
                <Link
                  key={c.path}
                  href={c.path}
                  className="inline-flex min-h-11 items-center gap-2 px-5 rounded-full bg-pl-elevated border border-pl-soft
                             text-sm font-semibold text-pl-text hover:border-pl-accent hover:text-pl-accent
                             motion-safe:transition-colors focus-visible:outline-2 focus-visible:outline-offset-2
                             focus-visible:outline-pl-accent"
                >
                  {c.regionLabel}
                  <span aria-hidden="true">→</span>
                </Link>
              ))}
            </nav>
          </div>
        )}
        {bands.length === 0 ? (
          <div className="pl-container-shell px-4 sm:px-6 py-12">
            <p className="text-pl-text-muted text-lg mb-2">
              Aktuell sind keine Bands für diesen Anlass eingetragen.
            </p>
            <p className="text-pl-text-muted text-sm mb-6">
              Neue Bands werden regelmäßig ergänzt. Schau gerne in den verwandten Kategorien nach.
            </p>
            <Link
              href="/bands"
              className="text-pl-primary text-sm hover:opacity-80 motion-safe:transition-opacity"
            >
              Alle Bands entdecken →
            </Link>
          </div>
        ) : (
          <Suspense fallback={null}>
            <BandExplorer
              key={category.slug}
              bands={bands}
              regions={regions}
              lockedOccasion={category.slug}
              themeImages={themeImages}
              bandartLinks={bandartLinks}
            />
          </Suspense>
        )}
      </section>

      {/* Optionaler redaktioneller Text (lib/content/occasionEditorial.ts):
          unter den Bandkarten, vor den verwandten Anlaessen. */}
      {editorial && <OccasionEditorial content={editorial} />}

      {/* Verwandte Kategorien – immer sichtbar. Bühnenfläche (bg-pl-stage)
          jetzt explizit statt ueber den Legacy-Body-Hintergrund geerbt --
          zuvor griff hier text-pl-text (heller-Grund-Token, dunkler Text)
          auf dunklem Grund und war praktisch unlesbar. */}
      {related.length > 0 && (
        <section className="bg-pl-stage py-12 px-4 sm:px-6 border-t border-pl-stage-divider">
          <div className="pl-container-shell">
            <h2 className="text-base font-semibold text-pl-on-stage mb-4">
              Weitere Anlässe entdecken
            </h2>
            <div className="flex flex-wrap gap-2">
              {related.map((cat) => (
                <Link
                  key={cat.slug}
                  href={`/veranstaltung/${cat.slug}`}
                  className="inline-flex min-h-11 items-center px-4 py-2 rounded-full text-sm font-medium
                             text-pl-on-stage border border-pl-on-stage-muted
                             transition-[transform,background-color,border-color] duration-200 ease-out
                             hover:border-pl-accent-light hover:bg-pl-stage-elevated
                             active:duration-100 active:bg-pl-stage-elevated motion-safe:active:scale-[0.96]
                             focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pl-accent-light"
                >
                  {cat.title}
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}
    </>
  );
}
