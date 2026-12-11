'use client';

import dynamic from 'next/dynamic';

const StreetTrack = dynamic(() => import('@/components/route/StreetTrack'), {
  ssr: false,
  loading: () => <p className="p-6 text-white">Cargando mapa de recorridos…</p>,
});

export default function StreetTrackPage() {
  return <StreetTrack />;
}
