import type {
  ClientMessage,
  LegalActionsResult,
  PlayerView,
  PublicRoomInfo,
  RoomDeadlineInfo,
  SeatColor,
  ServerMessage,
  ViewerIdentity,
} from '@catan/shared';
import {
  RoomHost,
  type ConnectionMeta,
  type RoomConnection,
  type RoomStorageAdapter,
} from '../room-host.js';

export class InMemoryDurableStorage implements RoomStorageAdapter {
  private map = new Map<string, unknown>();
  public alarmAt: number | null = null;

  constructor(private readonly deepCloneOnWrite = true) {}

  async get<T>(key: string): Promise<T | undefined> {
    const val = this.map.get(key);
    if (val === undefined) return undefined;
    return this.deepCloneOnWrite
      ? (JSON.parse(JSON.stringify(val)) as T)
      : (val as T);
  }

  async put<T>(key: string, value: T): Promise<void> {
    this.map.set(
      key,
      this.deepCloneOnWrite ? JSON.parse(JSON.stringify(value)) : value,
    );
  }

  async setAlarm(timestampMs: number): Promise<void> {
    this.alarmAt = timestampMs;
  }

  async deleteAlarm(): Promise<void> {
    this.alarmAt = null;
  }
}

export class MockSocket implements RoomConnection {
  public meta: ConnectionMeta | null = null;
  public closed = false;
  public closeCode?: number;
  public closeReason?: string;
  public rawMessages: string[] = [];
  public parsedMessages: ServerMessage[] = [];
  public messageCount = 0;
  public latestRoom: PublicRoomInfo | null = null;
  public latestView: PlayerView | null = null;
  public latestLegal: LegalActionsResult | null = null;
  public latestYou: ViewerIdentity | null = null;
  public latestDeadline: RoomDeadlineInfo | null = null;
  public rejected: Array<{ error: string; stepId: number }> = [];
  public errors: Array<{ code: string; error: string }> = [];
  public onServerMessage?: (msg: ServerMessage, raw: string) => void;

  constructor(
    public readonly id: string,
    private readonly retainHistory = true,
  ) {}

  send(payload: string): void {
    const parsed = JSON.parse(payload) as ServerMessage;
    this.messageCount++;
    if (this.retainHistory) {
      this.rawMessages.push(payload);
      this.parsedMessages.push(parsed);
    }
    if (parsed.type === 'ROOM') {
      this.latestRoom = parsed.room;
      this.latestYou = parsed.you;
    } else if (parsed.type === 'STATE') {
      this.latestRoom = parsed.room;
      this.latestView = parsed.view;
      this.latestLegal = parsed.legal;
      this.latestYou = parsed.you;
      this.latestDeadline = parsed.deadline;
    } else if (parsed.type === 'ACTION_REJECTED') {
      this.rejected.push({ error: parsed.error, stepId: parsed.stepId });
    } else if (parsed.type === 'ERROR') {
      this.errors.push({ code: parsed.code, error: parsed.error });
    }
    this.onServerMessage?.(parsed, payload);
  }

  close(code?: number, reason?: string): void {
    this.closed = true;
    this.closeCode = code;
    this.closeReason = reason;
  }

  getMeta(): ConnectionMeta | null {
    return this.meta;
  }

  setMeta(meta: ConnectionMeta): void {
    this.meta = meta;
  }
}

export class TestRoomHarness {
  public storage: InMemoryDurableStorage;
  public sockets = new Map<string, MockSocket>();
  public clock = 100_000;
  public host: RoomHost;
  private sockSeq = 1;

  constructor(
    public readonly roomCode = 'ABCDEF',
    seed = 42,
    private readonly opts: {
      deepCloneStorage?: boolean;
      retainSocketHistory?: boolean;
    } = {},
  ) {
    this.storage = new InMemoryDurableStorage(opts.deepCloneStorage ?? true);
    this.host = this.createHost(seed);
  }

  private createHost(seed?: number): RoomHost {
    return new RoomHost({
      roomCode: this.roomCode,
      storage: this.storage,
      getConnections: () =>
        Array.from(this.sockets.values()).filter((s) => !s.closed),
      now: () => this.clock,
      seed,
    });
  }

  simulateRestart(): void {
    this.sockets.clear();
    this.host = this.createHost();
  }

  async openSocket(accountId?: string): Promise<MockSocket> {
    const sock = new MockSocket(
      `sock_${this.sockSeq++}`,
      this.opts.retainSocketHistory ?? true,
    );
    if (accountId) {
      sock.setMeta({
        memberId: null,
        sessionToken: null,
        isSpectator: false,
        accountId,
      });
    }
    this.sockets.set(sock.id, sock);
    await this.host.onConnect(sock);
    return sock;
  }

  async send(sock: MockSocket, msg: ClientMessage): Promise<void> {
    await this.host.onMessage(sock, JSON.stringify(msg));
  }

  async sendRaw(sock: MockSocket, raw: string): Promise<void> {
    await this.host.onMessage(sock, raw);
  }

  async disconnect(sock: MockSocket): Promise<void> {
    sock.closed = true;
    await this.host.onClose(sock);
  }

  async joinPlayer(
    name: string,
    color: SeatColor,
    sessionToken: string,
    accountId?: string,
  ): Promise<MockSocket> {
    const sock = await this.openSocket(accountId);
    await this.send(sock, { type: 'HELLO', sessionToken });
    await this.send(sock, { type: 'JOIN', name, color });
    return sock;
  }

  async advanceToAlarm(): Promise<boolean> {
    if (this.storage.alarmAt === null) return false;
    this.clock = Math.max(this.clock, this.storage.alarmAt);
    await this.host.onAlarm();
    return true;
  }

  socketForSeat(seat: number): MockSocket {
    for (const sock of this.sockets.values()) {
      if (!sock.closed && sock.latestYou?.seat === seat) return sock;
    }
    throw new Error(`No connected socket for seat ${seat}`);
  }
}
