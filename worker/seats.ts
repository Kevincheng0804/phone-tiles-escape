import { DurableObject } from "cloudflare:workers";
import type { Slot } from "../shared/session.ts";

export interface Env {
  ROOM: DurableObjectNamespace;
  GAME: DurableObjectNamespace;
}

interface Seat {
  clientId: string;
  socket: WebSocket | null;
  lastSeen: number;
}

/** 手機每 5 秒會送一次訊息，超過這個時間沒消息就當作斷線。 */
const STALE_MS = 20_000;

/**
 * 一個房間兩支手機：分配 A 和 B、斷線重連、清掉沒有回應的連線。
 * 狀態只放在記憶體，房間閒置後就消失。
 */
export abstract class TwoSeatRoom<In extends { type: string }, Out> extends DurableObject<Env> {
  private seats: Partial<Record<Slot, Seat>> = {};
  private sweeper: ReturnType<typeof setInterval> | null = null;

  protected abstract handle(slot: Slot, message: In): void;
  /** 有人加入、離線，或狀態改變後，要送給某支手機的內容。 */
  protected abstract stateFor(slot: Slot): Out;
  protected onConnect(_slot: Slot, _url: URL, _isNewPhone: boolean): void {}
  protected onPresence(): void {}

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const clientId = url.searchParams.get("client") ?? "";
    if (!/^[\w-]{8,64}$/.test(clientId)) return new Response("Bad client id", { status: 400 });

    const { 0: client, 1: server } = new WebSocketPair();
    server.accept();
    const taken = this.takeSeat(clientId, server);
    if (!taken) {
      server.close(4001, "room full");
      return new Response(null, { status: 101, webSocket: client });
    }
    const { slot, isNewPhone } = taken;

    server.addEventListener("message", (event) => {
      const seat = this.seats[slot];
      if (seat?.socket !== server || typeof event.data !== "string") return;
      seat.lastSeen = Date.now();
      try {
        const message = JSON.parse(event.data) as In & { t0?: number };
        if (message.type === "ping") {
          server.send(JSON.stringify({ type: "pong", t0: message.t0, serverTime: Date.now() }));
        } else {
          this.handle(slot, message);
        }
      } catch (error) {
        console.error("bad message", error);
      }
    });
    const leave = () => {
      const seat = this.seats[slot];
      if (seat?.socket !== server) return;
      seat.socket = null;
      this.onPresence();
      this.broadcast();
    };
    server.addEventListener("close", leave);
    server.addEventListener("error", leave);

    this.sweeper ??= setInterval(() => this.sweep(), 5000);
    this.onConnect(slot, url, isNewPhone);
    this.onPresence();
    this.broadcast();
    return new Response(null, { status: 101, webSocket: client });
  }

  protected get online(): Record<Slot, boolean> {
    return { A: !!this.seats.A?.socket, B: !!this.seats.B?.socket };
  }

  protected broadcast(): void {
    for (const slot of ["A", "B"] as const) {
      const seat = this.seats[slot];
      if (!seat?.socket) continue;
      try {
        seat.socket.send(JSON.stringify(this.stateFor(slot)));
      } catch {
        seat.socket = null;
      }
    }
  }

  private takeSeat(clientId: string, socket: WebSocket): { slot: Slot; isNewPhone: boolean } | null {
    const slots: Slot[] = ["A", "B"];
    const slot =
      slots.find((s) => this.seats[s]?.clientId === clientId) ??
      slots.find((s) => !this.seats[s]) ??
      slots.find((s) => !this.seats[s]!.socket);
    if (!slot) return null;
    const previous = this.seats[slot];
    this.seats[slot] = { clientId, socket, lastSeen: Date.now() };
    previous?.socket?.close(4000, "replaced");
    return { slot, isNewPhone: previous?.clientId !== clientId };
  }

  private sweep(): void {
    const seats = Object.values(this.seats);
    for (const seat of seats) {
      if (seat.socket && Date.now() - seat.lastSeen > STALE_MS) {
        seat.socket.close(4002, "stale");
        seat.socket = null;
        this.onPresence();
        this.broadcast();
      }
    }
    if (seats.every((seat) => !seat.socket) && this.sweeper) {
      clearInterval(this.sweeper);
      this.sweeper = null;
    }
  }
}
