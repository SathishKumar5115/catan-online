import { useCallback, useEffect, useRef, useState } from 'react';
import PartySocket from 'partysocket';
import type {
  ClientGameAction,
  ClientMessage,
  DevCardType,
  LegalActionsResult,
  PlayerView,
  PublicRoomInfo,
  Resource,
  RoomDeadlineInfo,
  SandboxJumpTarget,
  SandboxStateSnapshot,
  SeatColor,
  ServerMessage,
  UpdateRoomSettings,
  ViewerIdentity,
} from '@catan/shared';
import { getOrCreateSessionToken } from '../lib/session.js';

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected';

export interface ToastNotice {
  readonly id: number;
  readonly kind: 'error' | 'info' | 'warning';
  readonly text: string;
}

export interface UseGameRoomResult {
  room: PublicRoomInfo | null;
  you: ViewerIdentity | null;
  view: PlayerView | null;
  legal: LegalActionsResult | null;
  deadline: RoomDeadlineInfo | null;
  deadlineTotalMs: number | null;
  sandboxState: SandboxStateSnapshot | null;
  status: ConnectionStatus;
  clockOffsetMs: number;
  actionPending: boolean;
  rejectionNonce: number;
  toast: ToastNotice | null;
  kickedReason: string | null;
  roomClosedReason: string | null;
  alreadyInRoomCode: string | null;
  sendMessage: (msg: ClientMessage) => boolean;
  joinRoom: (name: string, color: SeatColor) => void;
  leaveRoom: () => void;
  kickMember: (memberId: string) => void;
  updateSettings: (settings: UpdateRoomSettings) => void;
  toggleReady: (ready?: boolean) => void;
  startGame: () => void;
  sendAction: (action: ClientGameAction) => boolean;
  setPauseOffers: (paused: boolean) => void;
  pauseGame: () => void;
  resumeGame: () => void;
  setAutopilot: (seat: number, enabled: boolean) => void;
  endGame: () => void;
  rematch: () => void;
  sendChat: (text: string) => boolean;
  claimRejoinCode: (code: string) => void;
  clearToast: () => void;
  // Sandbox-only helpers (server rejects in normal rooms or from non-owners)
  sandboxAddDummy: () => void;
  sandboxRemoveDummy: (memberId: string) => void;
  sandboxSetKeepOrder: (keepLobbyOrder: boolean) => void;
  sandboxSetSeat: (seat: number) => void;
  sandboxSetSeeAll: (enabled: boolean) => void;
  sandboxGrant: (
    seat: number,
    resource: Resource,
    delta: number,
    bypassBank?: boolean,
  ) => void;
  sandboxGiveDevCard: (
    seat: number,
    cardType: DevCardType,
    bypassBank?: boolean,
  ) => void;
  sandboxSetNextRoll: (dice: readonly [number, number] | null) => void;
  sandboxMoveRobber: (hexId: string) => void;
  sandboxJumpTo: (target: SandboxJumpTarget) => void;
  sandboxReset: (sameBoard: boolean) => void;
}

export function useGameRoom(
  roomCode: string | null,
  initialRejoinCode?: string | null,
): UseGameRoomResult {
  const [room, setRoom] = useState<PublicRoomInfo | null>(null);
  const [you, setYou] = useState<ViewerIdentity | null>(null);
  const [view, setView] = useState<PlayerView | null>(null);
  const [legal, setLegal] = useState<LegalActionsResult | null>(null);
  const [deadline, setDeadline] = useState<RoomDeadlineInfo | null>(null);
  const [deadlineTotalMs, setDeadlineTotalMs] = useState<number | null>(null);
  const [sandboxState, setSandboxState] = useState<SandboxStateSnapshot | null>(
    null,
  );
  const [status, setStatus] = useState<ConnectionStatus>('disconnected');
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [actionPending, setActionPending] = useState(false);
  const [rejectionNonce, setRejectionNonce] = useState(0);
  const [toast, setToast] = useState<ToastNotice | null>(null);
  const [kickedReason, setKickedReason] = useState<string | null>(null);
  const [roomClosedReason, setRoomClosedReason] = useState<string | null>(null);
  const [alreadyInRoomCode, setAlreadyInRoomCode] = useState<string | null>(
    null,
  );

  const socketRef = useRef<PartySocket | null>(null);
  const recentMessagesRef = useRef<ServerMessage[]>([]);
  const toastSeqRef = useRef(1);
  const toastTimerRef = useRef<number | null>(null);
  const pendingRejoinRef = useRef<string | null>(initialRejoinCode ?? null);
  pendingRejoinRef.current = initialRejoinCode ?? null;

  const pushToast = useCallback(
    (kind: ToastNotice['kind'], text: string) => {
      const id = toastSeqRef.current++;
      setToast({ id, kind, text });
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = window.setTimeout(() => {
        setToast((cur) => (cur?.id === id ? null : cur));
      }, 4200);
    },
    [],
  );

  const clearToast = useCallback(() => {
    setToast(null);
  }, []);

  const sendMessage = useCallback((msg: ClientMessage): boolean => {
    const sock = socketRef.current;
    if (!sock || sock.readyState !== WebSocket.OPEN) {
      return false;
    }
    sock.send(JSON.stringify(msg));
    return true;
  }, []);

  useEffect(() => {
    if (!roomCode) {
      setRoom(null);
      setYou(null);
      setView(null);
      setLegal(null);
      setDeadline(null);
      setDeadlineTotalMs(null);
      setSandboxState(null);
      recentMessagesRef.current = [];
      setStatus('disconnected');
      setActionPending(false);
      setKickedReason(null);
      setRoomClosedReason(null);
      setAlreadyInRoomCode(null);
      return;
    }

    const normalizedCode = roomCode.toUpperCase();
    const sessionToken = getOrCreateSessionToken();
    setStatus('connecting');
    setActionPending(false);
    setKickedReason(null);
    setRoomClosedReason(null);
    setAlreadyInRoomCode(null);

    const socket = new PartySocket({
      host: window.location.host,
      party: 'game-room',
      room: normalizedCode,
      maxEnqueuedMessages: 0,
    });
    socketRef.current = socket;

    const sendPing = () => {
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: 'PING', ts: Date.now() }));
      }
    };

    const sendHello = () => {
      const hello: ClientMessage = {
        type: 'HELLO',
        sessionToken,
        ...(pendingRejoinRef.current
          ? { rejoinCode: pendingRejoinRef.current }
          : {}),
      };
      socket.send(JSON.stringify(hello));
      sendPing();
    };

    const requestSyncOrReconnect = () => {
      const sock = socketRef.current;
      if (!sock) return;
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(JSON.stringify({ type: 'SYNC' }));
        sendPing();
      } else if (sock.readyState === WebSocket.CLOSED) {
        sock.reconnect();
      }
    };

    socket.addEventListener('open', () => {
      setStatus('connected');
      setActionPending(false);
      sendHello();
    });

    socket.addEventListener('close', () => {
      setStatus('disconnected');
      setActionPending(false);
    });

    socket.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as ServerMessage;
        recentMessagesRef.current = [
          ...recentMessagesRef.current.slice(-49),
          msg,
        ];
        if (msg.type === 'ROOM') {
          setRoom(msg.room);
          setYou(msg.you);
          setView(null);
          setLegal(null);
          setDeadline(null);
          setDeadlineTotalMs(null);
          setSandboxState(null);
          setActionPending(false);
          pendingRejoinRef.current = null;
        } else if (msg.type === 'STATE') {
          setRoom(msg.room);
          setYou(msg.you);
          setView(msg.view);
          setLegal(msg.legal);
          setDeadline(msg.deadline);
          setDeadlineTotalMs(
            msg.deadlineTotalMs ?? msg.deadline?.seats[0]?.totalMs ?? null,
          );
          setActionPending(false);
          pendingRejoinRef.current = null;
        } else if (msg.type === 'SANDBOX_STATE') {
          setSandboxState(msg.sandboxState);
        } else if (msg.type === 'ACTION_REJECTED') {
          setActionPending(false);
          setRejectionNonce((n) => n + 1);
          pushToast('warning', msg.error);
          if (socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ type: 'SYNC' }));
          }
        } else if (msg.type === 'ERROR') {
          setActionPending(false);
          if (msg.code === 'KICKED') {
            setKickedReason(msg.error);
            socket.close();
          } else if (
            msg.code === 'ROOM_CLOSED' ||
            msg.code === 'ROOM_EXPIRED' ||
            msg.code === 'ROOM_NOT_FOUND' ||
            msg.code === 'SANDBOX_PRIVATE'
          ) {
            setRoomClosedReason(msg.error);
            socket.close();
          } else if (msg.code === 'ALREADY_IN_ROOM') {
            const match = /room\s+([A-Z0-9]{6})/i.exec(msg.error);
            setAlreadyInRoomCode(match ? match[1]!.toUpperCase() : null);
            pushToast('error', msg.error);
          } else {
            pushToast('error', msg.error);
          }
        } else if (msg.type === 'PONG') {
          const now = Date.now();
          if (typeof msg.ts === 'number') {
            const rtt = Math.max(0, now - msg.ts);
            setClockOffsetMs(msg.serverTime - (msg.ts + rtt / 2));
          } else {
            setClockOffsetMs(msg.serverTime - now);
          }
        }
      } catch {
        // Ignore malformed messages
      }
    });

    const pingInterval = window.setInterval(sendPing, 30_000);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        requestSyncOrReconnect();
      }
    };
    const handleOnline = () => {
      requestSyncOrReconnect();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', handleOnline);

    return () => {
      window.clearInterval(pingInterval);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('online', handleOnline);
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      socket.close();
      socketRef.current = null;
    };
  }, [roomCode, pushToast]);

  const joinRoom = useCallback(
    (name: string, color: SeatColor) => {
      sendMessage({ type: 'JOIN', name: name.trim(), color });
    },
    [sendMessage],
  );

  const leaveRoom = useCallback(() => {
    sendMessage({ type: 'LEAVE' });
  }, [sendMessage]);

  const kickMember = useCallback(
    (memberId: string) => {
      sendMessage({ type: 'KICK', memberId });
    },
    [sendMessage],
  );

  const updateSettings = useCallback(
    (settings: UpdateRoomSettings) => {
      sendMessage({ type: 'UPDATE_SETTINGS', settings });
    },
    [sendMessage],
  );

  const toggleReady = useCallback(
    (ready?: boolean) => {
      sendMessage({
        type: 'TOGGLE_READY',
        ...(ready !== undefined ? { ready } : {}),
      });
    },
    [sendMessage],
  );

  const startGame = useCallback(() => {
    setActionPending(true);
    if (!sendMessage({ type: 'START' })) {
      setActionPending(false);
    }
  }, [sendMessage]);

  const sendAction = useCallback(
    (action: ClientGameAction): boolean => {
      // Never send seat — the server always fills seat from connection
      const clean = { ...action };
      delete clean.seat;
      setActionPending(true);
      const ok = sendMessage({ type: 'ACTION', action: clean });
      if (!ok) {
        setActionPending(false);
      }
      return ok;
    },
    [sendMessage],
  );

  const setPauseOffers = useCallback(
    (paused: boolean) => {
      sendMessage({ type: 'SET_PAUSE_OFFERS', paused });
    },
    [sendMessage],
  );

  const pauseGame = useCallback(() => {
    sendMessage({ type: 'PAUSE' });
  }, [sendMessage]);

  const resumeGame = useCallback(() => {
    sendMessage({ type: 'RESUME' });
  }, [sendMessage]);

  const setAutopilot = useCallback(
    (seat: number, enabled: boolean) => {
      sendMessage({ type: 'SET_AUTOPILOT', seat, enabled });
    },
    [sendMessage],
  );

  const endGame = useCallback(() => {
    sendMessage({ type: 'END_GAME' });
  }, [sendMessage]);

  const rematch = useCallback(() => {
    setActionPending(true);
    if (!sendMessage({ type: 'REMATCH' })) {
      setActionPending(false);
    }
  }, [sendMessage]);

  const sendChat = useCallback(
    (text: string): boolean => {
      const trimmed = text.trim();
      if (!trimmed) return false;
      return sendMessage({ type: 'CHAT', text: trimmed });
    },
    [sendMessage],
  );

  const claimRejoinCode = useCallback(
    (code: string) => {
      sendMessage({
        type: 'HELLO',
        sessionToken: getOrCreateSessionToken(),
        rejoinCode: code.trim().toUpperCase(),
      });
    },
    [sendMessage],
  );

  // Expose read-only debug hook ONLY in sandbox rooms for the sandbox owner;
  // strictly undefined in normal rooms and outside sandbox rooms.
  useEffect(() => {
    const win = window as unknown as Record<string, unknown>;
    if (room?.isSandbox && you?.isSandboxOwner) {
      const hook = Object.freeze({
        view,
        legal,
        room,
        you,
        sandboxState,
        messages: Object.freeze([...recentMessagesRef.current]),
      });
      Object.defineProperty(win, '__catanSandbox', {
        value: hook,
        configurable: true,
        writable: false,
        enumerable: true,
      });
    } else {
      delete win['__catanSandbox'];
    }
    return () => {
      delete win['__catanSandbox'];
    };
  }, [room, you, view, legal, sandboxState]);

  const sandboxAddDummy = useCallback(() => {
    sendMessage({ type: 'SANDBOX_ADD_DUMMY' });
  }, [sendMessage]);

  const sandboxRemoveDummy = useCallback(
    (memberId: string) => {
      sendMessage({ type: 'SANDBOX_REMOVE_DUMMY', memberId });
    },
    [sendMessage],
  );

  const sandboxSetKeepOrder = useCallback(
    (keepLobbyOrder: boolean) => {
      sendMessage({ type: 'SANDBOX_SET_KEEP_ORDER', keepLobbyOrder });
    },
    [sendMessage],
  );

  const sandboxSetSeat = useCallback(
    (seat: number) => {
      sendMessage({ type: 'SANDBOX_SET_SEAT', seat });
    },
    [sendMessage],
  );

  const sandboxSetSeeAll = useCallback(
    (enabled: boolean) => {
      if (!enabled) {
        setSandboxState(null);
      }
      sendMessage({ type: 'SANDBOX_SET_SEE_ALL', enabled });
    },
    [sendMessage],
  );

  const sandboxGrant = useCallback(
    (
      seat: number,
      resource: Resource,
      delta: number,
      bypassBank = false,
    ) => {
      sendMessage({
        type: 'SANDBOX_GRANT',
        seat,
        resource,
        delta,
        bypassBank,
      });
    },
    [sendMessage],
  );

  const sandboxGiveDevCard = useCallback(
    (seat: number, cardType: DevCardType, bypassBank = false) => {
      sendMessage({
        type: 'SANDBOX_GIVE_DEV_CARD',
        seat,
        cardType,
        bypassBank,
      });
    },
    [sendMessage],
  );

  const sandboxSetNextRoll = useCallback(
    (dice: readonly [number, number] | null) => {
      sendMessage({
        type: 'SANDBOX_SET_NEXT_ROLL',
        dice: dice ? [dice[0], dice[1]] : null,
      });
    },
    [sendMessage],
  );

  const sandboxMoveRobber = useCallback(
    (hexId: string) => {
      sendMessage({ type: 'SANDBOX_MOVE_ROBBER', hexId });
    },
    [sendMessage],
  );

  const sandboxJumpTo = useCallback(
    (target: SandboxJumpTarget) => {
      setActionPending(true);
      if (!sendMessage({ type: 'SANDBOX_JUMP_TO', target })) {
        setActionPending(false);
      }
    },
    [sendMessage],
  );

  const sandboxReset = useCallback(
    (sameBoard: boolean) => {
      setActionPending(true);
      if (!sendMessage({ type: 'SANDBOX_RESET', sameBoard })) {
        setActionPending(false);
      }
    },
    [sendMessage],
  );

  return {
    room,
    you,
    view,
    legal,
    deadline,
    deadlineTotalMs,
    sandboxState,
    status,
    clockOffsetMs,
    actionPending,
    rejectionNonce,
    toast,
    kickedReason,
    roomClosedReason,
    alreadyInRoomCode,
    sendMessage,
    joinRoom,
    leaveRoom,
    kickMember,
    updateSettings,
    toggleReady,
    startGame,
    sendAction,
    setPauseOffers,
    pauseGame,
    resumeGame,
    setAutopilot,
    endGame,
    rematch,
    sendChat,
    claimRejoinCode,
    clearToast,
    sandboxAddDummy,
    sandboxRemoveDummy,
    sandboxSetKeepOrder,
    sandboxSetSeat,
    sandboxSetSeeAll,
    sandboxGrant,
    sandboxGiveDevCard,
    sandboxSetNextRoll,
    sandboxMoveRobber,
    sandboxJumpTo,
    sandboxReset,
  };
}
