import type { SeatColor } from '@catan/shared';

const TOKEN_KEY = 'catan_session_token';
const NAME_KEY = 'catan_player_name';
const COLOR_KEY = 'catan_guest_color';

export function getOrCreateSessionToken(): string {
  let token = window.localStorage.getItem(TOKEN_KEY);
  if (!token) {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    window.localStorage.setItem(TOKEN_KEY, token);
  }
  return token;
}

export function getSavedPlayerName(): string {
  return window.localStorage.getItem(NAME_KEY) ?? '';
}

export function savePlayerName(name: string): void {
  window.localStorage.setItem(NAME_KEY, name.trim());
}

export function getSavedGuestColor(): SeatColor | null {
  const val = window.localStorage.getItem(COLOR_KEY);
  if (
    val === 'red' ||
    val === 'blue' ||
    val === 'orange' ||
    val === 'white' ||
    val === 'green' ||
    val === 'brown'
  ) {
    return val;
  }
  return null;
}

export function saveGuestColor(color: SeatColor): void {
  window.localStorage.setItem(COLOR_KEY, color);
}

export function getRoomCodeFromUrl(): string | null {
  const match = /^\/r\/([A-Za-z0-9-]+)\/?$/.exec(window.location.pathname);
  if (match) {
    const clean = match[1]!.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    return clean.length === 6 ? clean : null;
  }
  // Legacy ?room= fallback
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('room');
  if (raw) {
    const clean = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    return clean.length === 6 ? clean : null;
  }
  return null;
}

export function navigateToRoom(code: string | null): void {
  const target = code ? `/r/${code.toUpperCase()}` : '/';
  if (window.location.pathname !== target || window.location.search) {
    window.history.pushState({}, '', target);
  }
}

export function buildJoinLink(roomCode: string): string {
  return `${window.location.origin}/r/${roomCode.toUpperCase()}`;
}
