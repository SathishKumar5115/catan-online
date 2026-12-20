import { useCallback, useEffect, useState } from 'react';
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
  fetchCurrentUser,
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

export default function App() {
  const { prefs, updatePrefs, toggleMute } = usePlayerPreferences();
  const manifest = useArtManifest();

  const [roomCode, setRoomCode] = useState<string | null>(() =>
    getRoomCodeFromUrl(),
  );
  const [user, setUser] = useState<AuthUser | null>(null);
  const [guestName, setGuestName] = useState<string>(() => getSavedPlayerName());
  const [guestColor, setGuestColor] = useState<SeatColor | null>(() =>
    getSavedGuestColor(),
  );
  const [activeRoomCode, setActiveRoomCode] = useState<string | null>(null);
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [homeError, setHomeError] = useState<string | null>(null);

  // Modals
  const [authModalMode, setAuthModalMode] = useState<'login' | 'signup' | null>(
    null,
  );
  const [profileOpen, setProfileOpen] = useState(false);
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const game = useGameRoom(roomCode);

  // Sync browser back/forward navigation
  useEffect(() => {
    const onPop = () => setRoomCode(getRoomCodeFromUrl());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Load current user & active room on mount
  const refreshSession = useCallback(async () => {
    const [me, active] = await Promise.all([
      fetchCurrentUser(),
      fetchActiveRoom(getOrCreateSessionToken()),
    ]);
    setUser(me);
    setActiveRoomCode(active);
  }, []);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const handleGuestNameChange = (next: string) => {
    setGuestName(next);
    savePlayerName(next);
  };

  const enterRoom = useCallback((code: string) => {
    const clean = code.trim().toUpperCase();
    setHomeError(null);
    navigateToRoom(clean);
    setRoomCode(clean);
  }, []);

  const exitToHome = useCallback(() => {
    if (roomCode) {
      game.leaveRoom();
    }
    navigateToRoom(null);
    setRoomCode(null);
    void refreshSession();
  }, [roomCode, game, refreshSession]);

  const handleCreateRoom = async () => {
    setHomeError(null);
    setCreatingRoom(true);
    try {
      const code = await createRoomOnServer(getOrCreateSessionToken());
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

  // Render screen based on roomCode & room.stage
  let screen: React.ReactNode;

  if (!roomCode) {
    screen = (
      <HomeScreen
        user={user}
        guestName={guestName}
        onGuestNameChange={handleGuestNameChange}
        activeRoomCode={activeRoomCode}
        colorBlind={prefs.colorBlind}
        creatingRoom={creatingRoom}
        error={homeError}
        onCreateRoom={() => void handleCreateRoom()}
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
      <div className="flex min-h-full items-center justify-center bg-[#e8f1f8] p-4">
        <div
          data-testid="room-closed-card"
          className="w-full max-w-md rounded-2xl border-2 border-slate-300 bg-white p-6 text-center shadow-xl"
        >
          <h1 className="text-xl font-extrabold text-slate-900">
            {game.kickedReason
              ? 'Removed from room'
              : game.room?.stage === 'EXPIRED'
                ? 'Room expired'
                : 'Room closed'}
          </h1>
          <p className="mt-2 text-sm font-semibold text-slate-600">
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
            className="mt-5 rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-extrabold text-white shadow hover:bg-sky-700"
          >
            Back to home
          </button>
        </div>
      </div>
    );
  } else if (!game.room || !game.you) {
    screen = (
      <div className="flex min-h-full items-center justify-center bg-[#e8f1f8] p-4">
        <div className="rounded-2xl border-2 border-slate-200 bg-white px-8 py-6 text-center shadow-lg">
          <div className="font-mono text-lg font-extrabold tracking-widest text-sky-700">
            {roomCode}
          </div>
          <p className="mt-2 text-sm font-bold text-slate-600">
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
            className="mt-4 rounded-xl border border-slate-300 px-4 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50"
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
        onClaimRejoinCode={game.claimRejoinCode}
        onOpenSettings={() => setSettingsOpen(true)}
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
      />
    );
  } else {
    screen = (
      <div className="flex min-h-full items-center justify-center bg-[#e8f1f8]">
        <p className="text-sm font-bold text-slate-600">Loading board…</p>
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
