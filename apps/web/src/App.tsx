import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import type { AuthUser, SeatColor } from '@catan/shared';
import { AdminModal } from './components/AdminModal.js';
import { AuthModal } from './components/AuthModal.js';
import { EndScreen } from './components/EndScreen.js';
import { EventToast } from './components/EventToast.js';
import { GameTable } from './components/GameTable.js';
import { HomeScreen } from './components/HomeScreen.js';
import { LeaderboardModal } from './components/LeaderboardModal.js';
import { LobbyScreen } from './components/LobbyScreen.js';
import { ProfileModal } from './components/ProfileModal.js';
import { SettingsModal } from './components/SettingsModal.js';
import { useGameRoom } from './hooks/useGameRoom.js';
import {
  ApiError,
  createRoomOnServer,
  fetchActiveRoom,
  fetchCurrentSession,
} from './lib/api.js';
import { useArtManifest } from './lib/art.js';
import { usePlayerPreferences } from './lib/player-settings.js';
import {
  getOrCreateSessionToken,
  getRoomCodeFromUrl,
  getSavedGuestColor,
  getSavedPlayerName,
  navigateToRoom,
  saveGuestColor,
  savePlayerName,
} from './lib/session.js';

const LazyDevGallery = import.meta.env.DEV
  ? lazy(() =>
      import('./components/DevGallery.js').then((m) => ({
        default: m.DevGallery,
      })),
    )
  : null;

export default function App() {
  const { prefs, updatePrefs, toggleMute } = usePlayerPreferences();
  const manifest = useArtManifest();

  const [isDevGalleryRoute, setIsDevGalleryRoute] = useState<boolean>(
    () =>
      import.meta.env.DEV &&
      window.location.pathname.replace(/\/+$/, '') === '/dev/gallery',
  );
  const [roomCode, setRoomCode] = useState<string | null>(() =>
    getRoomCodeFromUrl(),
  );
  const [user, setUser] = useState<AuthUser | null>(null);
  const [canSandbox, setCanSandbox] = useState(false);
  const [guestName, setGuestName] = useState<string>(() =>
    getSavedPlayerName(),
  );
  const [guestColor, setGuestColor] = useState<SeatColor | null>(() =>
    getSavedGuestColor(),
  );
  const [activeRoomCode, setActiveRoomCode] = useState<string | null>(null);
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [homeError, setHomeError] = useState<string | null>(null);

  const [authModalMode, setAuthModalMode] = useState<'login' | 'signup' | null>(
    null,
  );
  const [profileOpen, setProfileOpen] = useState(false);
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const game = useGameRoom(isDevGalleryRoute ? null : roomCode);

  useEffect(() => {
    const onPop = () => {
      setIsDevGalleryRoute(
        import.meta.env.DEV &&
          window.location.pathname.replace(/\/+$/, '') === '/dev/gallery',
      );
      setRoomCode(getRoomCodeFromUrl());
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const refreshSession = useCallback(async () => {
    const [session, active] = await Promise.all([
      fetchCurrentSession(),
      fetchActiveRoom(getOrCreateSessionToken()),
    ]);
    setUser(session.user);
    setCanSandbox(session.canSandbox);
    setActiveRoomCode(active);
  }, []);

  useEffect(() => {
    if (!isDevGalleryRoute) {
      void refreshSession();
    }
  }, [refreshSession, isDevGalleryRoute]);

  if (import.meta.env.DEV && isDevGalleryRoute && LazyDevGallery) {
    return (
      <Suspense
        fallback={
          <div className="sea-surface flex h-full items-center justify-center text-white font-display font-extrabold">
            Loading gallery…
          </div>
        }
      >
        <LazyDevGallery manifest={manifest} />
      </Suspense>
    );
  }

  const handleGuestNameChange = (next: string) => {
    setGuestName(next);
    savePlayerName(next);
  };

  const enterRoom = (code: string) => {
    const clean = code.trim().toUpperCase();
    setHomeError(null);
    navigateToRoom(clean);
    setRoomCode(clean);
  };

  const exitToHome = () => {
    if (roomCode) {
      game.leaveRoom();
    }
    navigateToRoom(null);
    setRoomCode(null);
    void refreshSession();
  };

  const handleCreateRoom = async (sandbox = false) => {
    setHomeError(null);
    setCreatingRoom(true);
    try {
      const code = await createRoomOnServer(
        getOrCreateSessionToken(),
        sandbox ? { sandbox: true } : undefined,
      );
      enterRoom(code);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.activeRoomCode) {
          setActiveRoomCode(err.activeRoomCode);
        }
        setHomeError(err.message);
      } else {
        setHomeError('Could not create room. Please try again.');
      }
    } finally {
      setCreatingRoom(false);
    }
  };

  let screen: React.ReactNode;

  if (!roomCode) {
    screen = (
      <HomeScreen
        user={user}
        canSandbox={canSandbox}
        guestName={guestName}
        onGuestNameChange={handleGuestNameChange}
        activeRoomCode={activeRoomCode}
        colorBlind={prefs.colorBlind}
        creatingRoom={creatingRoom}
        error={homeError}
        onCreateRoom={() => void handleCreateRoom(false)}
        onCreateSandbox={() => void handleCreateRoom(true)}
        onJoinRoom={enterRoom}
        onOpenAuth={(mode) => setAuthModalMode(mode)}
        onOpenProfile={() => setProfileOpen(true)}
        onOpenLeaderboard={() => setLeaderboardOpen(true)}
        onOpenAdmin={() => setAdminOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
      />
    );
  } else if (
    game.kickedReason ||
    game.roomClosedReason ||
    game.room?.stage === 'CLOSED' ||
    game.room?.stage === 'EXPIRED'
  ) {
    screen = (
      <div className="sea-surface flex min-h-full items-center justify-center p-4">
        <div
          data-testid="room-closed-card"
          className="parchment-panel w-full max-w-md p-6 text-center shadow-2xl"
        >
          <h1 className="font-display text-xl font-extrabold text-slate-900">
            {game.kickedReason
              ? 'Removed from room'
              : game.room?.stage === 'EXPIRED'
                ? 'Room expired'
                : 'Room closed'}
          </h1>
          <p className="mt-2 text-sm font-semibold text-slate-700">
            {game.kickedReason ??
              game.roomClosedReason ??
              'This room is no longer open.'}
          </p>
          <button
            type="button"
            onClick={() => {
              navigateToRoom(null);
              setRoomCode(null);
              void refreshSession();
            }}
            className="tile-btn font-display mt-5 h-11 px-6 text-sm font-extrabold"
          >
            Back to home
          </button>
        </div>
      </div>
    );
  } else if (!game.room || !game.you) {
    screen = (
      <div className="sea-surface flex min-h-full items-center justify-center p-4">
        <div className="parchment-panel px-8 py-6 text-center shadow-2xl">
          <div className="font-display text-lg font-extrabold tracking-widest text-[#1561A8]">
            {roomCode}
          </div>
          <p className="mt-2 text-sm font-bold text-slate-700">
            {game.status === 'disconnected'
              ? 'Reconnecting to room…'
              : 'Connecting to room…'}
          </p>
          <button
            type="button"
            onClick={() => {
              navigateToRoom(null);
              setRoomCode(null);
            }}
            className="font-display mt-4 rounded-[6px] bg-black/10 px-4 py-1.5 text-xs font-extrabold text-slate-800 hover:bg-black/15"
          >
            Cancel
          </button>
        </div>
      </div>
    );
  } else if (game.room.stage === 'LOBBY') {
    screen = (
      <LobbyScreen
        room={game.room}
        you={game.you}
        user={user}
        guestName={guestName}
        preferredGuestColor={guestColor}
        colorBlind={prefs.colorBlind}
        actionPending={game.actionPending}
        onGuestNameChange={handleGuestNameChange}
        onJoin={(name, color) => {
          setGuestColor(color);
          saveGuestColor(color);
          game.joinRoom(name, color);
        }}
        onLeave={exitToHome}
        onKick={game.kickMember}
        onUpdateSettings={game.updateSettings}
        onToggleReady={() => game.toggleReady()}
        onStart={game.startGame}
        onSendChat={game.sendChat}
        onClaimRejoinCode={game.claimRejoinCode}
        onOpenSettings={() => setSettingsOpen(true)}
        onSandboxAddDummy={game.sandboxAddDummy}
        onSandboxRemoveDummy={game.sandboxRemoveDummy}
        onSandboxSetKeepOrder={game.sandboxSetKeepOrder}
      />
    );
  } else if (
    game.room.stage === 'GAME_OVER' ||
    game.room.stage === 'ENDED_BY_HOST'
  ) {
    screen = (
      <EndScreen
        view={game.view}
        room={game.room}
        you={game.you}
        colorBlind={prefs.colorBlind}
        actionPending={game.actionPending}
        onRematch={game.rematch}
        onLeave={exitToHome}
      />
    );
  } else if (game.view) {
    screen = (
      <GameTable
        view={game.view}
        legal={game.legal}
        room={game.room}
        you={game.you}
        deadline={game.deadline}
        clockOffsetMs={game.clockOffsetMs}
        actionPending={game.actionPending}
        rejectionNonce={game.rejectionNonce}
        manifest={manifest}
        prefs={prefs}
        onToggleMute={toggleMute}
        onSendAction={game.sendAction}
        onSendChat={game.sendChat}
        onSetPauseOffers={game.setPauseOffers}
        onPause={game.pauseGame}
        onResume={game.resumeGame}
        onSetAutopilot={game.setAutopilot}
        onEndGame={game.endGame}
        onLeave={exitToHome}
        onOpenSettings={() => setSettingsOpen(true)}
        sandboxState={game.sandboxState}
        onSandboxSetSeat={game.sandboxSetSeat}
        onSandboxSetSeeAll={game.sandboxSetSeeAll}
        onSandboxGrant={game.sandboxGrant}
        onSandboxGiveDevCard={game.sandboxGiveDevCard}
        onSandboxSetNextRoll={game.sandboxSetNextRoll}
        onSandboxMoveRobber={game.sandboxMoveRobber}
        onSandboxJumpTo={game.sandboxJumpTo}
        onSandboxReset={game.sandboxReset}
      />
    );
  } else {
    screen = (
      <div className="sea-surface flex min-h-full items-center justify-center">
        <p className="font-display text-sm font-extrabold text-white">
          Loading board…
        </p>
      </div>
    );
  }

  return (
    <div className="h-full w-full">
      {screen}

      <EventToast toast={game.toast} onDismiss={game.clearToast} />

      {authModalMode && (
        <AuthModal
          initialMode={authModalMode}
          onSuccess={(u) => {
            setUser(u);
            setAuthModalMode(null);
            void refreshSession();
          }}
          onClose={() => setAuthModalMode(null)}
        />
      )}

      {profileOpen && user && (
        <ProfileModal
          user={user}
          colorBlind={prefs.colorBlind}
          onUpdated={(u) => setUser(u)}
          onLoggedOut={() => {
            setUser(null);
            setProfileOpen(false);
          }}
          onClose={() => setProfileOpen(false)}
        />
      )}

      {leaderboardOpen && (
        <LeaderboardModal
          colorBlind={prefs.colorBlind}
          onClose={() => setLeaderboardOpen(false)}
        />
      )}

      {adminOpen && user?.isAdmin && (
        <AdminModal onClose={() => setAdminOpen(false)} />
      )}

      {settingsOpen && (
        <SettingsModal
          prefs={prefs}
          onUpdate={updatePrefs}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
}
