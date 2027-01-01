interface Handlers<State> {
  onState(state: State): void;
  onConnection(connected: boolean): void;
  onRefused(reason: "full" | "replaced"): void;
}

/** 同一個分頁重新整理或斷線重連後，仍是同一支手機。 */
function clientId(): string {
  let id = sessionStorage.getItem("client");
  if (!id) {
    id = crypto.randomUUID();
    sessionStorage.setItem("client", id);
  }
  return id;
}

/** 和房間的連線：自動重連，並估計和伺服器的時間差。 */
export class RoomClient<Out extends { type: string }, State> {
  private socket: WebSocket | null = null;
  private syncs: { rtt: number; offset: number }[] = [];
  private stopped = false;

  constructor(
    /** 例如 /api/room/ABCD。 */
    private readonly path: string,
    private readonly handlers: Handlers<State>,
    private readonly query: Record<string, string> = {},
  ) {
    this.connect();
    setInterval(() => this.ping(), 5000);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "visible") return;
      if (this.socket?.readyState !== WebSocket.OPEN) this.socket?.close();
      // 休眠可能讓 performance.now() 停住，所以重新校時。
      this.syncs = [];
      this.burst();
    });
  }

  send(message: Out): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  /** 把本機的 performance.now() 換成伺服器時間。 */
  toServerTime(local: number): number {
    return local + (this.best()?.offset ?? performance.timeOrigin);
  }

  get rtt(): number | null {
    return this.best()?.rtt ?? null;
  }

  private best() {
    // 來回時間最短的那次，估計最準。
    return this.syncs.reduce<{ rtt: number; offset: number } | null>(
      (a, b) => (!a || b.rtt < a.rtt ? b : a),
      null,
    );
  }

  private connect(): void {
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    const query = new URLSearchParams({ client: clientId(), ...this.query });
    const socket = new WebSocket(`${scheme}://${location.host}${this.path}?${query}`);
    this.socket = socket;
    socket.addEventListener("open", () => {
      this.handlers.onConnection(true);
      this.burst();
    });
    socket.addEventListener("message", (e) => {
      const message = JSON.parse(e.data as string) as
        | (State & { type: "state" })
        | { type: "pong"; t0: number; serverTime: number };
      if (message.type === "state") return this.handlers.onState(message);
      const now = performance.now();
      const rtt = now - message.t0;
      this.syncs.push({ rtt, offset: message.serverTime - (message.t0 + rtt / 2) });
      if (this.syncs.length > 20) this.syncs.shift();
    });
    socket.addEventListener("close", (e) => {
      if (this.stopped) return;
      this.handlers.onConnection(false);
      if (e.code === 4001 || e.code === 4000) {
        this.stopped = true;
        this.handlers.onRefused(e.code === 4001 ? "full" : "replaced");
        return;
      }
      setTimeout(() => this.connect(), 1000);
    });
  }

  private ping(): void {
    if (this.socket?.readyState !== WebSocket.OPEN) return;
    this.socket.send(JSON.stringify({ type: "ping", t0: performance.now() }));
  }

  private burst(): void {
    for (let i = 0; i < 8; i++) setTimeout(() => this.ping(), i * 120);
  }
}
