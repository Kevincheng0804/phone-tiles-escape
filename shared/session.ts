import { matchCrossing, type Crossing, type Edge, type Match } from "./swipe.ts";

export type Slot = "A" | "B";
export type Mode = "full" | "quick";
export const otherSlot = (s: Slot): Slot => (s === "A" ? "B" : "A");

export interface Trial {
  from: Slot;
  /** 這次擺法中，兩支手機各用哪一邊相貼。 */
  edges: Record<Slot, Edge>;
  /** 同一種擺法的第二次滑動，不用重新擺放。 */
  sameLayout: boolean;
}

export type FailReason =
  | "wrong-edge" // 有接上，但判斷成別的邊
  | "no-entry" // 只偵測到滑出
  | "no-exit" // 只偵測到滑入
  | "mismatch" // 兩邊都有偵測到，但時間或方向對不起來
  | "interrupted" // 系統手勢中斷了觸控
  | "nothing"; // 使用者回報滑了沒反應

export interface Result {
  trial: Trial;
  ok: boolean;
  reason?: FailReason;
  match?: Match;
  exit?: Crossing;
  entry?: Crossing;
}

export interface SystemGesture {
  slot: Slot;
  kind: string;
}

export interface SessionView {
  phase: "lobby" | "testing" | "done";
  mode: Mode;
  index: number;
  total: number;
  trial: Trial | null;
  armed: boolean;
  notice: string;
  results: Result[];
  systemGestures: SystemGesture[];
}

const FULL_LAYOUTS: [Edge, Edge][] = [];
for (let a = 0; a < 4; a++) {
  // 來回排列，讓每次只需要動一支手機。
  const order = a % 2 === 0 ? [0, 1, 2, 3] : [3, 2, 1, 0];
  for (const b of order) FULL_LAYOUTS.push([a as Edge, b as Edge]);
}
const QUICK_LAYOUTS: [Edge, Edge][] = [[1, 3], [1, 0], [2, 0], [2, 3]];

export function makeTrials(mode: Mode): Trial[] {
  return (mode === "full" ? FULL_LAYOUTS : QUICK_LAYOUTS).flatMap(([A, B]) => [
    { from: "A" as const, edges: { A, B }, sameLayout: false },
    { from: "B" as const, edges: { A, B }, sameLayout: true },
  ]);
}

/** 只收到一半的資料時，再等這麼久才判定失敗。 */
export const GRACE_MS = 900;

interface Seen {
  slot: Slot;
  crossing: Crossing;
}

/** 滑動測試的流程與計分。時間由外部傳入，方便測試。 */
export class SwipeSession {
  private phase: SessionView["phase"] = "lobby";
  private mode: Mode = "full";
  private trials: Trial[] = [];
  private results: Result[] = [];
  private systemGestures: SystemGesture[] = [];
  private armedAt: number | null = null;
  private notice = "";
  private exits: Seen[] = [];
  private entries: Seen[] = [];
  private interrupted = false;
  /** 到了這個時間還沒配對成功，就記為失敗。 */
  deadline: number | null = null;

  start(mode: Mode): void {
    this.mode = mode;
    this.phase = "testing";
    this.trials = makeTrials(mode);
    this.results = [];
    this.systemGestures = [];
    this.notice = "";
    this.disarm();
  }

  arm(now: number): void {
    if (this.phase !== "testing") return;
    this.disarm();
    this.armedAt = now;
    this.notice = "";
  }

  crossing(slot: Slot, kind: "exit" | "entry", crossing: Crossing, now: number): void {
    // 前一次滑動的尾巴不能算進這一次。
    if (this.armedAt === null || crossing.startedAt < this.armedAt) return;
    (kind === "exit" ? this.exits : this.entries).push({ slot, crossing });

    const trial = this.trial()!;
    for (const exit of this.exits) {
      for (const entry of this.entries) {
        if (exit.slot === entry.slot) continue;
        const match = matchCrossing(exit.crossing, entry.crossing);
        if (!match) continue;
        if (exit.slot !== trial.from) {
          this.arm(now);
          this.notice = `方向相反了，請從 ${trial.from} 滑到 ${otherSlot(trial.from)}（這次不計）`;
          return;
        }
        const ok =
          match.exitEdge === trial.edges[exit.slot] && match.entryEdge === trial.edges[entry.slot];
        this.record(
          { trial, ok, reason: ok ? undefined : "wrong-edge", match, exit: exit.crossing, entry: entry.crossing },
          now,
        );
        return;
      }
    }
    if ((kind === "exit") === (slot === trial.from)) this.deadline ??= now + GRACE_MS;
  }

  systemGesture(slot: Slot, kind: string, now: number): void {
    if (this.phase !== "testing") return;
    this.systemGestures.push({ slot, kind });
    if (this.armedAt !== null && kind === "touchcancel") {
      this.interrupted = true;
      this.deadline ??= now + GRACE_MS;
    }
  }

  /** 使用者回報「滑了沒反應」。 */
  nothingHappened(now: number): void {
    if (this.armedAt !== null) this.record({ trial: this.trial()!, ok: false, reason: "nothing" }, now);
  }

  /** 作廢上一次的結果，重做一次。 */
  undo(): void {
    if (this.results.length === 0) return;
    this.results.pop();
    this.phase = "testing";
    this.disarm();
    this.notice = "已作廢上一次，請重做";
  }

  /** 回傳狀態是否改變。 */
  tick(now: number): boolean {
    if (this.deadline === null || now < this.deadline) return false;
    const trial = this.trial()!;
    const exit = this.exits.filter((e) => e.slot === trial.from).at(-1)?.crossing;
    const entry = this.entries.filter((e) => e.slot !== trial.from).at(-1)?.crossing;
    const reason: FailReason = this.interrupted
      ? "interrupted"
      : exit && entry
        ? "mismatch"
        : exit
          ? "no-entry"
          : "no-exit";
    this.record({ trial, ok: false, reason, exit, entry }, now);
    return true;
  }

  view(): SessionView {
    return {
      phase: this.phase,
      mode: this.mode,
      index: this.results.length,
      total: this.trials.length,
      trial: this.trial(),
      armed: this.armedAt !== null,
      notice: this.notice,
      results: this.results,
      systemGestures: this.systemGestures,
    };
  }

  private trial(): Trial | null {
    return this.phase === "testing" ? this.trials[this.results.length] : null;
  }

  private record(result: Result, now: number): void {
    this.results.push(result);
    this.notice = "";
    this.disarm();
    if (this.results.length === this.trials.length) this.phase = "done";
    else if (this.trial()!.sameLayout) this.arm(now);
  }

  private disarm(): void {
    this.armedAt = null;
    this.deadline = null;
    this.exits = [];
    this.entries = [];
    this.interrupted = false;
  }
}
