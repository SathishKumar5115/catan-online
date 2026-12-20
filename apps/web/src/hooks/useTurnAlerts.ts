import { useEffect, useRef, useState } from 'react';
import { soundManager } from '../lib/audio.js';

const BASE_TITLE = 'Catan Online';
const ALERT_TITLE = 'Your turn · Catan';

export function useTurnAlerts(
  isMyTurn: boolean,
  turnKey: string,
  bannerText: string,
): { banner: string | null } {
  const lastAlertedRef = useRef<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  useEffect(() => {
    if (!isMyTurn) {
      lastAlertedRef.current = null;
      setBanner(null);
      if (typeof document !== 'undefined') {
        document.title = BASE_TITLE;
      }
      return;
    }

    if (typeof document !== 'undefined') {
      document.title = ALERT_TITLE;
    }

    let timer: number | null = null;
    if (lastAlertedRef.current !== turnKey) {
      lastAlertedRef.current = turnKey;
      soundManager.play('turn-chime');
      setBanner(bannerText);
      timer = window.setTimeout(() => {
        setBanner(null);
      }, 2_000);
      try {
        if (
          typeof navigator !== 'undefined' &&
          typeof navigator.vibrate === 'function'
        ) {
          navigator.vibrate(140);
        }
      } catch {
        // Vibration blocked or unsupported
      }
    }

    return () => {
      if (timer !== null) {
        window.clearTimeout(timer);
      }
    };
  }, [isMyTurn, turnKey, bannerText]);

  useEffect(() => {
    return () => {
      if (typeof document !== 'undefined') {
        document.title = BASE_TITLE;
      }
    };
  }, []);

  return { banner };
}
