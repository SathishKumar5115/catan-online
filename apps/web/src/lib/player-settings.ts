import { useCallback, useEffect, useState } from 'react';
import { soundManager } from './audio.js';

export interface PlayerPreferences {
  /** 0..100 */
  volumePercent: number;
  muted: boolean;
  reduceMotion: boolean;
  colorBlind: boolean;
}

const PREFS_KEY = 'catan_player_prefs_v1';

function detectSystemReduceMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function loadPlayerPreferences(): PlayerPreferences {
  const defaultReduce = detectSystemReduceMotion();
  const defaultPrefs: PlayerPreferences = {
    volumePercent: Math.round(soundManager.getVolume() * 100),
    muted: soundManager.isMuted(),
    reduceMotion: defaultReduce,
    colorBlind: false,
  };

  if (typeof window === 'undefined') return defaultPrefs;
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return defaultPrefs;
    const parsed = JSON.parse(raw) as Partial<PlayerPreferences>;
    return {
      volumePercent:
        typeof parsed.volumePercent === 'number' &&
        Number.isFinite(parsed.volumePercent)
          ? Math.max(0, Math.min(100, Math.round(parsed.volumePercent)))
          : defaultPrefs.volumePercent,
      muted:
        typeof parsed.muted === 'boolean' ? parsed.muted : defaultPrefs.muted,
      reduceMotion:
        typeof parsed.reduceMotion === 'boolean'
          ? parsed.reduceMotion
          : defaultReduce,
      colorBlind:
        typeof parsed.colorBlind === 'boolean' ? parsed.colorBlind : false,
    };
  } catch {
    return defaultPrefs;
  }
}

function applyDomPreferences(prefs: PlayerPreferences): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (prefs.reduceMotion) {
    root.setAttribute('data-reduce-motion', 'true');
  } else {
    root.removeAttribute('data-reduce-motion');
  }
  if (prefs.colorBlind) {
    root.setAttribute('data-color-blind', 'true');
  } else {
    root.removeAttribute('data-color-blind');
  }
}

export function usePlayerPreferences() {
  const [prefs, setPrefs] = useState<PlayerPreferences>(() =>
    loadPlayerPreferences(),
  );

  useEffect(() => {
    applyDomPreferences(prefs);
    soundManager.setMuted(prefs.muted);
    if (!prefs.muted) {
      soundManager.setVolume(prefs.volumePercent / 100);
    }
    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // ignore storage errors
    }
  }, [prefs]);

  const updatePrefs = useCallback((patch: Partial<PlayerPreferences>) => {
    setPrefs((prev) => ({ ...prev, ...patch }));
  }, []);

  const toggleMute = useCallback(() => {
    setPrefs((prev) => {
      const nextMuted = !prev.muted;
      soundManager.setMuted(nextMuted);
      return { ...prev, muted: nextMuted };
    });
  }, []);

  return { prefs, updatePrefs, toggleMute };
}
