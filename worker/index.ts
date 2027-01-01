import { ROOM_PATTERN, type ClientMessage, type DeviceInfo, type ServerMessage } from "../shared/protocol.ts";
import type { GameClientMessage, GameServerMessage } from "../shared/game-protocol.ts";
import { act, advance, createGame, isGameId, type GameId, type GameState } from "../shared/games/index.ts";
import type { Action } from "../shared/games/common.ts";
import { Linker, type Joined } from "../shared/linker.ts";
import { otherSlot, SwipeSession, type Slot } from "../shared/session.ts";
import { TwoSeatRoom, type Env } from "./seats.ts";

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    const [, kind, code] = url.pathname.match(/^\/api\/(room|game)\/([^/]+)$/) ?? [];
    if (!code || !ROOM_PATTERN.test(code)) return new Response("Not found", { status: 404 });
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected WebSocket", { status: 426 });
    }
    const rooms = kind === "game" ? env.GAME : env.ROOM;
    return rooms.get(rooms.idFromName(code)).fetch(request);
  },
} satisfies ExportedHandler<Env>;

/** 滑動拼接測試的房間。 */
export class Room extends TwoSeatRoom<ClientMessage, ServerMessage> {
  private session = new SwipeSession();
  private devices: Partial<Record<Slot, DeviceInfo>> = {};

  protected stateFor(you: Slot): ServerMessage {
    return { type: "state", you, online: this.online, devices: this.devices, session: this.session.view() };
  }

  protected handle(slot: Slot, message: ClientMessage): void {
    const now = Date.now();
    switch (message.type) {
      case "info":
        this.devices[slot] = message.info;
        break;
      case "start":
        this.session.start(message.mode === "quick" ? "quick" : "full");
        break;
      case "arm":
        this.session.arm(now);
        break;
      case "crossing":
        this.session.crossing(slot, message.kind, message.crossing, now);
        this.scheduleTick();
        break;
      case "system-gesture":
        this.session.systemGesture(slot, message.kind, now);
        this.scheduleTick();
        break;
      case "nothing":
        this.session.nothingHappened(now);
        break;
      case "undo":
        this.session.undo();
        break;
      default:
        return;
    }
    this.broadcast();
  }

  private scheduleTick(): void {
    const { deadline } = this.session;
    if (deadline === null) return;
    setTimeout(
      () => {
        if (this.session.tick(Date.now())) this.broadcast();
      },
      Math.max(0, deadline - Date.now()) + 10,
    );
  }
}

/**
 * 遊戲房間。只在有人操作時才把狀態算到現在並送出，
 * 中間的動畫由兩支手機用同一套規則自己算。
 */
export class GameRoom extends TwoSeatRoom<GameClientMessage, GameServerMessage> {
  private game: GameId = "relay";
  private state: GameState | null = null;
  private ready: Record<Slot, boolean> = { A: false, B: false };
  private linker = new Linker();

  protected stateFor(you: Slot): GameServerMessage {
    return { type: "state", you, online: this.online, ready: this.ready, game: this.game, state: this.state };
  }

  protected onConnect(slot: Slot, url: URL, isNewPhone: boolean): void {
    if (isNewPhone) this.ready[slot] = false;
    // 由建立房間的人決定玩哪一款。
    const game = url.searchParams.get("game");
    if (slot === "A" && !this.state && isGameId(game)) this.game = game;
  }

  protected onPresence(): void {
    if (!this.state) return;
    // 有人斷線就暫停，免得角色自己走到輸。
    advance(this.state, Date.now());
    this.state.paused = !(this.online.A && this.online.B);
  }

  protected handle(slot: Slot, message: GameClientMessage): void {
    const now = Date.now();
    switch (message.type) {
      case "ready":
        this.ready[slot] = true;
        if (!this.state && this.ready.A && this.ready.B) this.start(now);
        break;
      case "restart":
        if (!this.state) return;
        this.start(now);
        break;
      case "crossing":
        // 只滑到一半還不算接上，不用通知手機。
        if (!this.link(this.linker.crossing(slot, message.kind, message.crossing, now), now)) return;
        break;
      case "tap-edge":
        if (!this.link(this.linker.tap(slot, message.edge, now) ?? this.fromFreePhone(slot, message.edge), now)) return;
        break;
      case "turn":
        this.apply({ type: "turn", slot, quarters: message.quarters }, now);
        break;
      case "move":
        this.apply({ type: "move", slot, x: message.x, y: message.y }, now);
        break;
      case "fire":
        this.apply({ type: "fire", slot, dx: message.dx, dy: message.dy }, now);
        break;
      case "next":
        this.apply({ type: "next" }, now);
        break;
      default:
        return;
    }
    this.broadcast();
  }

  private start(now: number): void {
    this.state = createGame(this.game, now, crypto.getRandomValues(new Uint32Array(1))[0], { solo: false });
    this.state.paused = !(this.online.A && this.online.B);
    this.linker = new Linker();
  }

  private apply(action: Action, now: number): void {
    if (!this.state) return;
    advance(this.state, now);
    act(this.state, action);
  }

  private link(joined: Joined | null, now: number): boolean {
    if (!joined || !this.state) return false;
    this.apply({ type: "link", ...joined }, now);
    return true;
  }

  /** 接力逃脫中，角色前進的那一邊是固定的，所以只要點空著的手機。 */
  private fromFreePhone(slot: Slot, edge: Joined["A"]): Joined | null {
    const s = this.state;
    if (s?.game !== "relay" || s.holder === slot) return null;
    return { [slot]: edge, [otherSlot(slot)]: s.exit } as Joined;
  }
}
