import { useEffect, useState } from 'react';

export type LayoutMode = 'desktop' | 'tablet' | 'phone';

export interface ViewportInfo {
  readonly width: number;
  readonly height: number;
  readonly mode: LayoutMode;
  readonly isLandscape: boolean;
  readonly isTouch: boolean;
}

function readViewport(): ViewportInfo {
  if (typeof window === 'undefined') {
    return {
      width: 1280,
      height: 800,
      mode: 'desktop',
      isLandscape: true,
      isTouch: false,
    };
  }
  const width = window.innerWidth;
  const height = window.innerHeight;
  const mode: LayoutMode =
    width >= 1024 ? 'desktop' : width >= 768 ? 'tablet' : 'phone';
  const isTouch =
    (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
    navigator.maxTouchPoints > 0;
  return {
    width,
    height,
    mode,
    isLandscape: width > height,
    isTouch,
  };
}

export function useViewport(): ViewportInfo {
  const [vp, setVp] = useState<ViewportInfo>(readViewport);

  useEffect(() => {
    const onResize = () => setVp(readViewport());
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  return vp;
}
