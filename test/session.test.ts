import { describe, expect, it } from "vitest";
import { GRACE_MS, makeTrials, otherSlot, SwipeSession, type Slot } from "../shared/session.ts";
import { swipeReport, edgeTable } from "../shared/report.ts";
import type { Crossing, Edge } from "../shared/swipe.ts";

const cross = (edge: Edge, direction: number, t: number, startedAt = t): Crossing => ({
  edge, direction, t, startedAt, speed: 900, distance: 3,
});

/** 依目前題目做一次正確的滑動；override 可改成別的邊。 */
function swipe(s: SwipeSession, now: number, override?: { entryEdge?: Edge; from?: Slot }) {
  const trial = s.view().trial!;
  const from = override?.from ?? trial.from;
  const to = otherSlot(from);
  const out = trial.edges[from];
  const into = override?.entryEdge ?? trial.edges[to];
  s.crossing(from, "exit", cross(out, out * 90, now + 200, now), now + 210);
  s.crossing(to, "entry", cross(into, (into + 2) * 90, now + 250), now + 300);
}

describe("SwipeSession", () => {
  it("完整測試涵蓋 16 種接法、兩個方向", () => {
    const keys = makeTrials("full").map((t) => `${t.from}${t.edges.A}${t.edges.B}`);
    expect(new Set(keys).size).toBe(32);
  });

  it("全部滑對就完成並通過", () => {
    const s = new SwipeSession();
    s.start("full");
    for (let i = 0; i < 32; i++) {
      const now = 10_000 * (i + 1);
      if (!s.view().armed) s.arm(now);
      swipe(s, now + 1000);
    }
    const v = s.view();
    expect(v.phase).toBe("done");
    expect(v.results.every((r) => r.ok)).toBe(true);
    expect(swipeReport(v, {}, "今天")).toContain("成功 32/32，通過");
    expect(edgeTable(v.results)[0]).toEqual({ slot: "A", edge: "上", exit: "4/4", entry: "4/4" });
  });

  it("沒按「擺好了」之前的觸控不計", () => {
    const s = new SwipeSession();
    s.start("quick");
    swipe(s, 1000);
    expect(s.view().results).toHaveLength(0);
  });

  it("前一次滑動的尾巴不算進下一次", () => {
    const s = new SwipeSession();
    s.start("quick");
    s.arm(0);
    swipe(s, 1000);
    // 同一根手指繼續滑過 B，從另一邊離開。
    s.crossing("B", "exit", cross(1, 90, 1600, 1250), 1610);
    expect(s.tick(10_000)).toBe(false);
    expect(s.view().results).toHaveLength(1);
  });

  it("接到別的邊記為失敗", () => {
    const s = new SwipeSession();
    s.start("quick");
    s.arm(0);
    swipe(s, 1000, { entryEdge: 0 });
    expect(s.view().results[0]).toMatchObject({ ok: false, reason: "wrong-edge" });
  });

  it("方向相反不計分", () => {
    const s = new SwipeSession();
    s.start("quick");
    s.arm(0);
    swipe(s, 1000, { from: "B" });
    expect(s.view().results).toHaveLength(0);
    expect(s.view().notice).toContain("方向相反");
  });

  it("只收到滑出時，等一下再判失敗", () => {
    const s = new SwipeSession();
    s.start("quick");
    s.arm(0);
    s.crossing("A", "exit", cross(1, 90, 1000, 900), 1010);
    expect(s.tick(1010 + GRACE_MS - 1)).toBe(false);
    expect(s.tick(1010 + GRACE_MS)).toBe(true);
    expect(s.view().results[0].reason).toBe("no-entry");
  });

  it("滑入比滑出先送達也能配對", () => {
    const s = new SwipeSession();
    s.start("quick");
    s.arm(0);
    s.crossing("B", "entry", cross(3, 90, 1250), 1260);
    s.crossing("A", "exit", cross(1, 90, 1200, 1000), 1400);
    expect(s.view().results[0].ok).toBe(true);
  });

  it("作廢後重做同一題", () => {
    const s = new SwipeSession();
    s.start("quick");
    s.arm(0);
    const first = s.view().trial;
    s.nothingHappened(100);
    s.undo();
    expect(s.view().trial).toEqual(first);
    expect(s.view().armed).toBe(false);
  });
});
