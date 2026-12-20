import { Howl, Howler } from 'howler';

export type SoundEffectId =
  | 'dice-roll'
  | 'card-swish'
  | 'build-thunk'
  | 'robber-thud'
  | 'turn-chime'
  | 'trade-ping';

const MUTE_KEY = 'catan_audio_muted';
const VOLUME_KEY = 'catan_audio_volume';

const SFX_VOLUMES: Record<SoundEffectId, number> = {
  'dice-roll': 0.5,
  'card-swish': 0.4,
  'build-thunk': 0.5,
  'robber-thud': 0.52,
  'turn-chime': 0.45,
  'trade-ping': 0.45,
};

class SoundManager {
  private muted: boolean;
  private masterVolume: number;
  private cache = new Map<SoundEffectId, Howl>();

  constructor() {
    let savedMute = false;
    let savedVol = 0.85;
    try {
      savedMute = window.localStorage.getItem(MUTE_KEY) === '1';
      const rawVol = window.localStorage.getItem(VOLUME_KEY);
      if (rawVol !== null) {
        const parsed = Number.parseFloat(rawVol);
        if (Number.isFinite(parsed)) {
          savedVol = Math.max(0, Math.min(1, parsed));
        }
      }
    } catch {
      savedMute = false;
      savedVol = 0.85;
    }
    this.muted = savedMute;
    this.masterVolume = savedVol;
    Howler.mute(savedMute);
    Howler.volume(savedVol);
  }

  isMuted(): boolean {
    return this.muted;
  }

  getVolume(): number {
    return this.masterVolume;
  }

  setMuted(next: boolean): void {
    this.muted = next;
    Howler.mute(next);
    try {
      window.localStorage.setItem(MUTE_KEY, next ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }

  setVolume(next: number): void {
    const clamped = Math.max(0, Math.min(1, next));
    this.masterVolume = clamped;
    Howler.volume(clamped);
    if (clamped === 0 && !this.muted) {
      this.setMuted(true);
    } else if (clamped > 0 && this.muted) {
      this.setMuted(false);
    }
    try {
      window.localStorage.setItem(VOLUME_KEY, String(clamped));
    } catch {
      // ignore storage errors
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  play(id: SoundEffectId): void {
    if (this.muted || this.masterVolume <= 0) return;
    if (typeof window === 'undefined') return;
    try {
      let howl = this.cache.get(id);
      if (!howl) {
        howl = new Howl({
          src: [`/audio/${id}.wav`],
          volume: SFX_VOLUMES[id],
          preload: true,
        });
        this.cache.set(id, howl);
      }
      howl.play();
    } catch {
      // Ignore autoplay blocks until user interacts
    }
  }
}

export const soundManager = new SoundManager();
