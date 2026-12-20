import { useEffect, useState } from 'react';
import type { DevCardType, HarborType, Resource, Terrain } from '@catan/shared';

export interface ArtManifest {
  readonly generatedAt: string;
  readonly tiles: Readonly<Record<Terrain, Readonly<Record<string, string>>>>;
  readonly robber: Readonly<Record<string, string>> | null;
  readonly sea: Readonly<Record<string, string>> | null;
  readonly harbors: Readonly<Record<HarborType, Readonly<Record<string, string>>>>;
  readonly devCards: Readonly<
    Record<Exclude<DevCardType, 'victoryPoint'>, Readonly<Record<string, string>>>
  >;
  readonly vpCards: Readonly<Record<string, Readonly<Record<string, string>>>>;
  readonly resourceCards: Readonly<
    Record<Resource | 'dev-generic' | 'card-back', Readonly<Record<string, string>>>
  >;
}

let manifestPromise: Promise<ArtManifest | null> | null = null;
let cachedManifest: ArtManifest | null | undefined = undefined;

export function loadArtManifest(): Promise<ArtManifest | null> {
  if (cachedManifest !== undefined) {
    return Promise.resolve(cachedManifest);
  }
  if (!manifestPromise) {
    manifestPromise = fetch('/art/manifest.json')
      .then(async (res) => {
        if (!res.ok) return null;
        const ct = res.headers.get('content-type') ?? '';
        if (!ct.includes('json')) return null;
        const data = (await res.json()) as ArtManifest;
        if (!data || !data.tiles || !data.resourceCards) return null;
        return data;
      })
      .catch(() => null)
      .then((m) => {
        cachedManifest = m;
        return m;
      });
  }
  return manifestPromise;
}

export function useArtManifest(): ArtManifest | null {
  const [manifest, setManifest] = useState<ArtManifest | null>(() =>
    cachedManifest === undefined ? null : cachedManifest,
  );

  useEffect(() => {
    let active = true;
    void loadArtManifest().then((m) => {
      if (active) setManifest(m);
    });
    return () => {
      active = false;
    };
  }, []);

  return manifest;
}

export function pickVpVariantUrl(
  manifest: ArtManifest | null,
  cardId: string,
  size: '160' | '320' = '320',
): string | null {
  if (!manifest) return null;
  const keys = Object.keys(manifest.vpCards).sort();
  if (keys.length === 0) return null;
  let hash = 0;
  for (let i = 0; i < cardId.length; i++) {
    hash = (hash * 31 + cardId.charCodeAt(i)) >>> 0;
  }
  const key = keys[hash % keys.length]!;
  return manifest.vpCards[key]?.[size] ?? manifest.vpCards[key]?.['160'] ?? null;
}

export function getDevCardUrl(
  manifest: ArtManifest | null,
  type: DevCardType,
  cardId: string,
  size: '160' | '320' = '320',
): string | null {
  if (!manifest) return null;
  if (type === 'victoryPoint') {
    return pickVpVariantUrl(manifest, cardId, size);
  }
  const entry = manifest.devCards[type];
  return entry?.[size] ?? entry?.['160'] ?? null;
}

export function getResourceCardUrl(
  manifest: ArtManifest | null,
  key: Resource | 'dev-generic' | 'card-back',
  size: '160' | '320' = '160',
): string | null {
  if (!manifest) return null;
  const entry = manifest.resourceCards[key];
  return entry?.[size] ?? entry?.['320'] ?? null;
}
