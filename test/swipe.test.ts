import { describe, expect, it } from "vitest";
import { detectEntry, detectExit, matchCrossing, type Edge, type Point } from "../shared/swipe.ts";

const size = { width: 390, height: 844 };

function line(from: [number, number], to: [number, number], t0 = 0, ms = 200): Point[] {
  return Array.from({ length: 13 }, (_, i) => ({
    x: from[0] + ((to[0] - from[0]) * i) / 12,
    y: from[1] + ((to[1] - from[1]) * i) / 12,
    t: t0 + (ms * i) / 12,
  }));
}

/** 從中心滑到某一邊，以及從某一邊滑回中心。 */
const mid: Record<Edge, [number, number]> = { 0: [195, 3], 1: [387, 422], 2: [195, 841], 3: [3, 422] };
const center: [number, number] = [195, 422];
const edges: Edge[] = [0, 1, 2, 3];

describe("滑出與滑入", () => {
  it.each(edges)("認得第 %i 邊", (e) => {
    expect(detectExit(line(center, mid[e]), size, 0)?.edge).toBe(e);
    expect(detectEntry(line(mid[e], center), size, 0)?.edge).toBe(e);
  });

  it("停在畫面中間不算滑出", () => {
    expect(detectExit(line([50, 400], [200, 400]), size, 0)).toBeNull();
  });

  it("點一下不算滑動", () => {
    expect(detectExit([{ x: 385, y: 400, t: 0 }, { x: 386, y: 400, t: 60 }], size, 0)).toBeNull();
  });

  it("滑得很快、最後一點離邊緣較遠時仍算滑出", () => {
    expect(detectExit(line([20, 400], [300, 400], 0, 120), size, 0)?.edge).toBe(1);
  });

  it("畫面自動旋轉後仍回報機身的邊", () => {
    // 機身逆時針轉 90 度，畫面角度 90：畫面上方就是機身右邊。
    const landscape = { width: 844, height: 390 };
    const c = detectExit(line([422, 200], [422, 3]), landscape, 90);
    expect(c?.edge).toBe(1);
    expect(c?.direction).toBeCloseTo(90);
  });
});

describe("配對", () => {
  const combos = edges.flatMap((a) => edges.map((b) => [a, b] as const));
  it.each(combos)("第 %i 邊接第 %i 邊，相對角度正確", (a, b) => {
    const exit = detectExit(line(center, mid[a], 0), size, 0)!;
    const entry = detectEntry(line(mid[b], center, 260), size, 0)!;
    const m = matchCrossing(exit, entry)!;
    expect(m.relativeQuarter).toBe((a + 2 - b + 4) % 4);
    expect(m.residual).toBeCloseTo(0);
    expect(m.gapMs).toBeCloseTo(60);
  });

  it("時間差太久不配對", () => {
    const exit = detectExit(line(center, mid[1], 0), size, 0)!;
    const entry = detectEntry(line(mid[3], center, 2000), size, 0)!;
    expect(matchCrossing(exit, entry)).toBeNull();
  });
});
