import type { Slot } from "./session.ts";
import { matchCrossing, type Crossing, type Edge } from "./swipe.ts";

export type Joined = Record<Slot, Edge>;

const KEEP_MS = 1500;
const TAP_MS = 6000;

/** 從兩支手機的滑動或點按，判斷哪兩邊接在一起。 */
export class Linker {
  private seen: { slot: Slot; kind: "exit" | "entry"; crossing: Crossing; at: number }[] = [];
  private taps: Partial<Record<Slot, { edge: Edge; at: number }>> = {};

  crossing(slot: Slot, kind: "exit" | "entry", crossing: Crossing, now: number): Joined | null {
    this.seen = this.seen.filter((s) => now - s.at < KEEP_MS);
    for (const other of this.seen) {
      if (other.slot === slot || other.kind === kind) continue;
      const match =
        kind === "exit" ? matchCrossing(crossing, other.crossing) : matchCrossing(other.crossing, crossing);
      if (!match) continue;
      this.seen = [];
      return { [slot]: crossing.edge, [other.slot]: other.crossing.edge } as Joined;
    }
    this.seen.push({ slot, kind, crossing, at: now });
    return null;
  }

  /** 滑動不靈時的備案：兩支手機各點一下相貼的邊。 */
  tap(slot: Slot, edge: Edge, now: number): Joined | null {
    this.taps[slot] = { edge, at: now };
    const { A, B } = this.taps;
    if (!A || !B || Math.abs(A.at - B.at) > TAP_MS) return null;
    this.taps = {};
    return { A: A.edge, B: B.edge };
  }
}
