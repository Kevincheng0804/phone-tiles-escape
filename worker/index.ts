import { DurableObject } from "cloudflare:workers";
import { ROOM_PATTERN, type ClientMessage, type DeviceInfo, type ServerMessage } from "../shared/protocol.ts";
import { SwipeSession, type Slot } from "../shared/session.ts";

interface Env {
  ROOM: DurableObjectNamespace<Room>;
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    const code = url.pathname.match(/^\/api\/room\/([^/]+)$/)?.[1];
    if (!code || !ROOM_PATTERN.test(code)) return new Response("Not found", { status: 404 });
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected WebSocket", { status: 426 });
    }
    return env.ROOM.get(env.ROOM.idFromName(code)).fetch(request);
  },
} satisfies ExportedHandler<Env>;

interface Seat {
  clientId: string;
  socket: WebSocket | null;
  lastSeen: number;
  info?: DeviceInfo;
}

/** 手機每 5 秒會送一次訊息，超過這個時間沒消息就當作斷線。 */
const STALE_MS = 20_000;

/** 一個房間兩支手機。狀態只放在記憶體，房間閒置後就消失。 */
export class Room extends DurableObject<Env> {
  private seats: Partial<Record<Slot, Seat>> = {};
  private session = new SwipeSession();
  private sweeper: ReturnType<typeof setInterval> | null = null;

  async fetch(request: Request): Promise<Response> {
    const clientId = new URL(request.url).searchParams.get("client") ?? "";
    if (!/^[\w-]{8,64}$/.test(clientId)) return new Response("Bad client id", { status: 400 });

    const { 0: client, 1: server } = new WebSocketPair();
    server.accept();
    const slot = this.takeSeat(clientId, server);
    if (!slot) {
      server.close(4001, "room full");
      return new Response(null, { status: 101, webSocket: client });
    }

    server.addEventListener("message", (event) => {
      const seat = this.seats[slot];
      if (seat?.socket !== server || typeof event.data !== "string") return;
      seat.lastSeen = Date.now();
      try {
        this.handle(slot, seat, JSON.parse(event.data) as ClientMessage);
      } catch (error) {
        console.error("bad message", error);
      }
    });
    const leave = () => {
      const seat = this.seats[slot];
      if (seat?.socket !== server) return;
      seat.socket = null;
      this.broadcast();
    };
    server.addEventListener("close", leave);
    server.addEventListener("error", leave);

    this.sweeper ??= setInterval(() => this.sweep(), 5000);
    this.broadcast();
    return new Response(null, { status: 101, webSocket: client });
  }

  private takeSeat(clientId: string, socket: WebSocket): Slot | null {
    const slots: Slot[] = ["A", "B"];
    const slot =
      slots.find((s) => this.seats[s]?.clientId === clientId) ??
      slots.find((s) => !this.seats[s]) ??
      slots.find((s) => !this.seats[s]!.socket);
    if (!slot) return null;
    const previous = this.seats[slot];
    this.seats[slot] = { clientId, socket, lastSeen: Date.now() };
    previous?.socket?.close(4000, "replaced");
    return slot;
  }

  private handle(slot: Slot, seat: Seat, message: ClientMessage): void {
    const now = Date.now();
    switch (message.type) {
      case "ping":
        this.send(seat, { type: "pong", t0: message.t0, serverTime: now });
        return;
      case "info":
        seat.info = message.info;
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

  private sweep(): void {
    const seats = Object.values(this.seats);
    for (const seat of seats) {
      if (seat.socket && Date.now() - seat.lastSeen > STALE_MS) {
        seat.socket.close(4002, "stale");
        seat.socket = null;
        this.broadcast();
      }
    }
    if (seats.every((seat) => !seat.socket) && this.sweeper) {
      clearInterval(this.sweeper);
      this.sweeper = null;
    }
  }

  private broadcast(): void {
    const session = this.session.view();
    const online = { A: !!this.seats.A?.socket, B: !!this.seats.B?.socket };
    const devices = { A: this.seats.A?.info, B: this.seats.B?.info };
    for (const you of ["A", "B"] as const) {
      const seat = this.seats[you];
      if (seat) this.send(seat, { type: "state", you, online, devices, session });
    }
  }

  private send(seat: Seat, message: ServerMessage): void {
    try {
      seat.socket?.send(JSON.stringify(message));
    } catch {
      seat.socket = null;
    }
  }
}
