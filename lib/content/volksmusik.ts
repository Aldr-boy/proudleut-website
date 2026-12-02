// Inhalt der Seite /volksmusik. Quelle und Wortlaut: Volksmusik_Seite_V7
// (Text wörtlich übernommen, die Umsetzungsnotizen am Ende gehören nicht auf
// die Seite). Name, Ort, Besetzung und Anlass-Tags der Bandkarten kommen aus
// den Bandprofilen; die Slugs dienen nur der Auswahl und der Verlinkung.

import { absoluteUrl } from '../seo/metadata.ts';

export const VOLKSMUSIK_PATH = '/volksmusik';

// Ab dieser Zahl EINDEUTIGER aktiver Bands ist die Seite indexierbar und steht
// in der Sitemap; darunter noindex und nicht in der Sitemap. Eine Gruppe, die
// in zwei Abschnitten steht, zählt nur einmal.
export const VOLKSMUSIK_MIN_BANDS = 3;

export const volksmusikMeta = {
  title: 'Traditionelle Volksmusik buchen in Bayern – Wirtshausmusi & mehr | proudleut',
  description:
    'Volksmusik aus Bayern für Wirtshaus, Biergarten, Hoagascht, Volkstanz, Zoigl, Kirwa, Fahnenweihe und Hochzeit – direkt bei der Gruppe anfragen.',
  canonical: 'https://www.proudleut.com/volksmusik',
};

// Text mit Links: Teile sind entweder reiner Text oder ein Link. Ein Link ohne
// href wird als normaler Text ausgegeben (Ziel noch offen).
export type RichPart = string | { text: string; href?: string; external?: boolean };
export type RichText = RichPart[];

export const FESTZELT_LINK = '/veranstaltung/festzelt/bayern';
export const HOCHZEIT_LINK = '/veranstaltung/hochzeit';
export const PARTYBANDS_LINK = '/bands?bandtyp=Bayrische%20Partyband';
export const BOARISCH_TANZEN_URL = 'https://boarisch-tanzen.de';

// Finder, gefiltert auf die Bandart Volksmusik (Parameter bandtyp, Abgleich mit
// der Hauptbandart der Band, Groß-/Kleinschreibung egal).
export const VOLKSMUSIK_ALL_BANDS_URL = '/bands?bandtyp=Volksmusik';
export const VOLKSMUSIK_ALL_BANDS_LABEL = 'Alle Volksmusikgruppen ansehen →';

export const volksmusikSteps = {
  title: 'SO LÄUFT’S AUF PROUDLEUT',
  items: [
    'Bands mit dem Herz in der Merkliste sammeln, bis zu acht.',
    'Buchungsanfrage abschicken, an mehrere Bands gleichzeitig.',
    'Direkt mit der Band weitersprechen.',
  ],
};

export const volksmusikHero = {
  // Lokale Kopie des Titelbilds von Duanix Musi (/band/duanix-musi), 1864 x 1243 px.
  imageSrc: '/images/veranstaltung/volksmusik-duanix-musi.webp',
  imageAlt: 'Die Musiker der Tanzlmusi Duanix spielen vor einem alten Bauernhaus zünftig auf.',
  // Band im Headerfoto. Der Bandname in der Bildunterschrift verlinkt auf ihr
  // Profil, aber nur, wenn die Band aktiv und öffentlich ist.
  featuredBandSlug: 'duanix-musi' as string | undefined,
  caption: 'Im Bild: Die Duanix Musi aus Wasserburg a. Inn.',
  headline: 'Volksmusik buchen in Bayern',
  audience: 'Für Trachtenvereine, Heimatvereine, Tanzkreise und Wirte',
  intro:
    'Volksmusik ist bei uns kein Programmpunkt, sondern gehört dazu: zum Tanz, zum Wirtshaus am Sonntag, zum Biergarten, zur Kirwa oder zum Hoagascht im Trachtenheim. Hier findet ihr Volksmusikgruppen aus Bayern. Sie spielen meistens unverstärkt und wissen, welches Stück wann passt.',
  primaryButton: 'Gruppen ansehen',
};

export type VolksmusikGroup = {
  id: string;
  bands: { slug: string }[];
};

// Feste, kuratierte Auswahl je Abschnitt. Reihenfolge wie hier; dieselbe Gruppe
// darf in mehreren Abschnitten stehen. Kirwa/Festzelt hat bewusst keine Karten.
export const volksmusikGroups: VolksmusikGroup[] = [
  {
    id: 'hoagascht',
    bands: [
      { slug: 'duanix-musi' },
      { slug: 'tegernseer-tanzlmusi' },
      { slug: 'broeslschmarrn-duo' },
      { slug: 'urner-musi' },
      { slug: 'gaudinockerl' },
    ],
  },
  {
    id: 'volkstanz',
    bands: [
      { slug: 'tegernseer-tanzlmusi' },
      { slug: 'ruescherl-muse' },
      { slug: 'urner-musi' },
      { slug: 'kapelle-quetschnblech' },
    ],
  },
  {
    id: 'wirtshaus-zoigl',
    bands: [
      { slug: 'hulzstoussboum' },
      { slug: 'ruescherl-muse' },
      { slug: 'broeslschmarrn-duo' },
      { slug: 'duanix-musi' },
    ],
  },
];

export type VolksmusikSection = {
  id: string;
  heading: string;
  paragraphs: RichText[];
};

export const volksmusikAnlassHeading = 'Welche Volksmusik passt zu welchem Anlass?';

export const volksmusikSections: VolksmusikSection[] = [
  {
    id: 'hoagascht',
    heading: 'Hoagascht',
    paragraphs: [
      [
        'Bei einem Sänger- und Musikantenhoagascht treten mehrere Gruppen auf, oft drei oder vier. Sie wechseln sich ab: Mal spielt eine Musi, mal singt eine Gruppe, und häufig führt ein Sprecher durch das Programm. Im Mittelpunkt steht das Zuhören. Gefragt sind deshalb kleinere Besetzungen, die auch leise können. Veranstalter sind meistens Trachten- oder Heimatvereine, und viele Hoagascht-Abende finden jedes Jahr statt. Je nach Gegend heißt das Ganze auch Hoagaschd oder Hoagarten. Und wenn der offizielle Teil vorbei ist, wird oft am Tisch einfach weitergespielt.',
      ],
    ],
  },
  {
    id: 'volkstanz',
    heading: 'Volkstanz',
    paragraphs: [
      [
        'In Bayern finden jede Woche viele Volkstanzveranstaltungen statt, ob in Gasthäusern, in Biergärten, bei Dorffesten oder in Bierzelten. Ausgerichtet werden sie oft von Trachten- und Heimatvereinen oder Tanzkreisen. Getanzt werden Walzer, Polka, Zwiefache, Landler oder Figurentänze, und dafür braucht es eine Tanzlmusi, die das Tempo hält und das nötige Repertoire hat. Welche Besetzung passt, hängt von der Größe der Veranstaltung und des Tanzbodens ab.',
      ],
      [
        'Ein besonderer Termin im Jahr ist der Kathreintanz, traditionell der letzte Tanz vor dem Advent. Er geht auf den Namenstag der heiligen Katharina am 25. November zurück, daher der Spruch „Kathrein stellt den Tanz ein“.',
      ],
      [
        'Wo gerade überall getanzt wird, seht ihr auf ',
        { text: 'boarisch-tanzen.de', href: BOARISCH_TANZEN_URL, external: true },
        '.',
      ],
    ],
  },
  {
    id: 'wirtshaus-zoigl',
    heading: 'Wirtshausmusi und Zoigl',
    paragraphs: [
      [
        'Im Wirtshaus und in der Zoiglstube braucht es keine Bühne und keine Anlage. Eine kleine Besetzung mit Ziach, Gitarre, Tuba oder ein paar Blechbläsern reicht, dazu Lieder, die die Leute mitsingen können. Gespielt wird mitten unter den Gästen, oft über Stunden und mit Pausen, wie es gerade passt. Der Zoigl ist eine Tradition der nördlichen Oberpfalz: Die Zoiglstuben haben nur an bestimmten Wochenenden offen, und Musik gehört dort einfach dazu.',
      ],
    ],
  },
  {
    id: 'kirwa-festzelt',
    heading: 'Kirwa, Frühschoppen und Festzelt',
    paragraphs: [
      [
        'Hier darf’s lauter und voller werden. Bei der Kirwa, beim Frühschoppen oder im Festzelt spielt meist eine Blaskapelle, und es wird getanzt, gesungen und gefeiert. Passende Kapellen findet ihr bei unseren ',
        { text: 'Festzeltbands', href: FESTZELT_LINK },
        '.',
      ],
    ],
  },
  {
    id: 'hochzeit',
    heading: 'Hochzeit',
    paragraphs: [
      [
        'Volksmusik passt zur Hochzeit oft besser, als man denkt: beim Kirchenauszug, beim Sektempfang, beim Nachmittag im Biergarten oder abends zum Tanz. Viele Gruppen spielen auch nur einen Teil des Tages, und am Abend übernimmt eine Partyband. Mehr dazu auf der ',
        { text: 'Hochzeitsseite', href: HOCHZEIT_LINK },
        '.',
      ],
    ],
  },
  {
    id: 'vereinsfest',
    heading: 'Vereinsfest, Biergarten und Firmenfeier',
    paragraphs: [
      [
        'Ob Gründungsfest, Biergarten, Brauereifest oder eine Firmenfeier mit bayerischem Programm: Eine kleine Volksmusik-Besetzung sorgt für Stimmung, ohne dass sich die Leute anschreien müssen.',
      ],
    ],
  },
];

export const volksmusikBesetzungen = {
  heading: 'Besetzungen kurz erklärt',
  intro:
    'Viele Volksmusikgruppen spielen in mehreren Besetzungen, vom Duo bis zur vollen Kapelle. Fragt also ruhig nach, ob es auch kleiner oder größer geht. Die gängigsten Bezeichnungen:',
  items: [
    {
      term: 'Ziachmusi',
      text: 'rund um die Steirische Harmonika („Ziach“ oder „Quetschn“), oft mit Gitarre und Bass. Klein, beweglich, ideal fürs Wirtshaus.',
    },
    {
      term: 'Tanzlmusi',
      text: 'Besetzung zum Tanzen, oft Steirische, Gitarre und einige Blechbläser. Die richtige Wahl für den Volkstanz.',
    },
    {
      term: 'Stubenmusi und Saitenmusi',
      text: 'leise Besetzungen mit Zither, Hackbrett, Harfe oder Gitarre. Vor allem für Hoagascht und Advent.',
    },
    {
      term: 'Kleine Blasmusik',
      text: 'kleine Blasmusikbesetzung für Kirwa, Biergarten, Volkstanz und Frühschoppen, so wie sie traditionell in den Dörfern zu Hause war.',
    },
    { term: 'Große Blaskapelle', text: 'volle Besetzung fürs Festzelt und für große Feste.' },
    {
      term: 'Weisenbläser',
      text: 'ruhige Bläserstücke, etwa für Messen, Feiern im Freien oder den Advent.',
    },
    {
      term: 'Gesang',
      text: 'Zwei-, Drei- oder Viergesang, oft als eigene Gruppe beim Hoagascht dabei.',
    },
  ],
  outro:
    'Manche Gruppen bringen auch Extras mit, etwa Alphornbläser, Goaßlschnalzer oder Schuhplattler. Am besten direkt bei der Anfrage erwähnen.',
};

export const volksmusikAnfrage = {
  heading: 'Worauf ihr bei der Anfrage achten solltet',
  intro: 'Je mehr die Gruppe vorher weiß, desto schneller bekommt ihr eine passende Antwort:',
  items: [
    { term: 'Anlass, Datum und Ort', text: ', am besten mit Raumgröße' },
    { term: 'Zuhören, Tanzen oder Feiern?', text: ' Davon hängt ab, welche Besetzung passt.' },
    { term: 'Spielzeit', text: ', beim Hoagascht auch: wie viele Gruppen dabei sind' },
    { term: 'Unverstärkt oder mit Anlage?', text: ' Ist eine Gesangsanlage vor Ort?' },
    { term: 'Verpflegung', text: ', also ob es Brotzeit und Getränke für die Musikanten gibt' },
  ],
  outro:
    'Vereine planen ihre Termine oft lange vorher, besonders für Kirwa, Volkstanz und Hoagascht. Fragt am besten mindestens ein halbes Jahr vorher an.',
};

export const volksmusikFaq: {
  heading: string;
  items: { question: string; answer: RichText }[];
} = {
  heading: 'Häufige Fragen',
  items: [
    {
      question: 'Was kostet eine Volksmusikgruppe?',
      answer: [
        'Als Richtwert aus der Praxis: von einer Spende beim Hoagascht bis rund 300 € pro Stunde für die ganze Gruppe. Je nach Besetzung, Spielzeit, Erfahrung der Musiker und Anfahrt kann es auch darüber liegen. Am einfachsten fragt ihr direkt bei der Gruppe nach.',
      ],
    },
    {
      question: 'Braucht es eine Verstärkung?',
      answer: [
        'Im Wirtshaus, in der Stube und in kleinen Sälen meistens nicht. In größeren Räumen oder im Freien hilft oft eine kleine Gesangsanlage. Sprecht das am besten vorher mit der Gruppe ab.',
      ],
    },
    {
      question: 'Was ist der Unterschied zwischen einer Volksmusikgruppe und einer bayerischen Partyband?',
      answer: [
        'Eine Volksmusikgruppe spielt traditionelle Stücke, meist handgemacht und unverstärkt. Eine bayerische Partyband mischt Volksmusik mit Schlager, Rock und Charts und braucht dafür eine Anlage. Für Hoagascht, Volkstanz oder die Zoiglstube ist die Volksmusikgruppe die richtige Wahl. Wer bis in die Nacht feiern will, schaut eher bei den ',
        { text: 'bayerischen Partybands', href: PARTYBANDS_LINK },
        '.',
      ],
    },
    {
      question: 'Spielen die Gruppen auch außerhalb ihrer Region?',
      answer: [
        'Viele schon. Die Anfahrt wird dann meistens extra berechnet. Am besten fragt ihr direkt bei der Gruppe nach.',
      ],
    },
  ],
};

// Facebook-Seite der Blaskapelle (ochsentreiber.eu hat kein funktionierendes HTTPS
// und leitet ohnehin dorthin weiter).
export const OCHSENTREIBER_URL = 'https://www.facebook.com/profile.php?id=100041686816254';

export const volksmusikThanks: { heading: string; text: RichText } = {
  heading: 'Danke!',
  text: [
    'Beim Text zu dieser Seite hat uns Peter Wutzer von der ',
    { text: 'Blaskapelle Ochsentreiber', href: OCHSENTREIBER_URL, external: true },
    ' mit seinem Wissen aus der Volksmusik-Szene geholfen. Vergelt’s Gott!',
  ],
};

// Bands der Auswahl, die in der übergebenen Menge aktiver Slugs vorkommen
// (Gruppen und Reihenfolge bleiben erhalten; leere Gruppen entfallen).
export function resolveVolksmusikGroups(activeSlugs: ReadonlySet<string>): VolksmusikGroup[] {
  return volksmusikGroups
    .map((g) => ({ ...g, bands: g.bands.filter((b) => activeSlugs.has(b.slug)) }))
    .filter((g) => g.bands.length > 0);
}

// Eindeutige Slugs in Reihenfolge des ersten Auftretens.
export function uniqueVolksmusikSlugs(groups: VolksmusikGroup[]): string[] {
  return [...new Set(groups.flatMap((g) => g.bands.map((b) => b.slug)))];
}

// Zählt eindeutige Bands: eine Gruppe in zwei Abschnitten zählt einmal.
export function countVolksmusikBands(groups: VolksmusikGroup[]): number {
  return uniqueVolksmusikSlugs(groups).length;
}

// Minimales JSON-LD: CollectionPage mit ItemList über die (eindeutigen) Bandkarten.
export function buildVolksmusikJsonLd(bands: { slug: string; name: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: volksmusikHero.headline,
    description: volksmusikMeta.description,
    url: absoluteUrl(VOLKSMUSIK_PATH),
    inLanguage: 'de-DE',
    mainEntity: {
      '@type': 'ItemList',
      itemListElement: bands.map((b, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        name: b.name,
        url: absoluteUrl(`/band/${b.slug}`),
      })),
    },
  };
}
