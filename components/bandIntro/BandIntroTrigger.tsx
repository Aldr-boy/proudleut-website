'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { BandIntroModal } from './BandIntroModal';
import { BAND_INTRO_STARTED, trackBandIntroEvent } from '@/lib/analytics/bandIntroEvents';

type Props = {
  className: string;
  children: React.ReactNode;
};

// Desktop -> Modal, Mobile -> eigene Formularroute (Auftrag Abschnitt 16).
// Beide Varianten werden serverseitig stabil gerendert und ausschliesslich
// ueber die vorhandenen Tailwind-Breakpoints unterschieden (kein
// window.innerWidth, kein useEffect zur Viewport-Erkennung, kein
// User-Agent-Sniffing) -- exakt dasselbe Muster wie
// components/band/BandFloatingCta.tsx (hidden md:block / md:hidden), dort
// allerdings fuer zwei Varianten DESSELBEN Triggers. Hier schliessen sich
// Button (>= md) und Link (< md) gegenseitig aus, kein SSR-/
// Hydration-Mismatch moeglich.
export function BandIntroTrigger({ className, children }: Props) {
  const [modalOpen, setModalOpen] = useState(false);

  return (
    <>
      <Button
        onClick={() => {
          trackBandIntroEvent(BAND_INTRO_STARTED);
          setModalOpen(true);
        }}
        className={`hidden md:inline-flex ${className}`}
      >
        {children}
      </Button>

      {/* Zaehlung im Klick-Handler, vor der Navigation (clientseitig, kein Reload). */}
      <Button
        href="/fuer-bands/band-vorstellen"
        onClick={() => trackBandIntroEvent(BAND_INTRO_STARTED)}
        className={`md:hidden inline-flex ${className}`}
      >
        {children}
      </Button>

      <BandIntroModal isOpen={modalOpen} onClose={() => setModalOpen(false)} />
    </>
  );
}
