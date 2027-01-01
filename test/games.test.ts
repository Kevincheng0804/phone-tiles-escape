import { describe, expect, it } from "vitest";
import { act, advance, createGame } from "../shared/games/index.ts";
import { canEnter, relayReady, type RelayState } from "../shared/games/relay.ts";
import { LEVELS, segmentAt, type PuzzleState } from "../shared/games/puzzle.ts";
import { fire, passThrough, type Shell, type TankState } from "../shared/games/tank.ts";
import { edgePoint, H, W } from "../shared/games/common.ts";
import { otherSlot, type Slot } from "../shared/session.ts";
import { Linker } from "../shared/linker.ts";
import type { Edge } from "../shared/swipe.ts";

const EDGES: Edge[] = [0, 1, 2, 3];
const relay = (seed = 1) => createGame("relay", 0, seed, { solo: false }) as RelayState;
const tank = (solo = false, seed = 1) => createGame("tank", 0, seed, { solo }) as TankState;

/** 把空著的手機正確接到角色前方。 */
function connect(s: RelayState) {
  const free = otherSlot(s.holder);
  const edge = EDGES.find((e) => canEnter(s.tiles[free], e))!;
  act(s, { type: "link", A: 0, B: 0, [s.holder]: s.exit, [free]: edge } as never);
}

describe("接力逃脫", () => {
  it("什麼都不做會被怪物抓到", () => {
    const s = relay();
    for (let t = 0; t < 60_000; t += 1000) advance(s, t);
    expect(s.phase).toBe("lost");
    expect(s.crossed).toBe(0);
  });

  it.each([1, 2, 3, 4, 5])("每次花 5 秒接路就能逃脫（種子 %i）", (seed) => {
    const s = relay(seed);
    let now = 0;
    let arrived = 0;
    let crossed = 0;
    while (s.phase === "playing" && now < 400_000) {
      now += 100;
      advance(s, now);
      if (s.crossed !== crossed) [crossed, arrived] = [s.crossed, now];
      if (now - arrived > 5000 && !relayReady(s)) connect(s);
    }
    expect(s.phase).toBe("won");
    expect(s.crossed).toBe(s.goal);
  });

  it("空著的手機原地轉動後，可以從接不上變成接上", () => {
    const s = relay();
    s.tiles.B = { ports: [0, 1], only: null };
    act(s, { type: "link", A: 0, B: 2 });
    expect(relayReady(s)).toBe(false);
    // B 的下方朝向 A。順時針轉一格後，變成右方朝向 A。
    act(s, { type: "turn", slot: "B", quarters: 1 });
    expect(s.link!.B).toBe(1);
    expect(relayReady(s)).toBe(true);
  });

  it("轉動角色所在的手機沒有作用，並提醒玩家", () => {
    const s = relay();
    act(s, { type: "link", A: 0, B: 2 });
    act(s, { type: "turn", slot: "A", quarters: 1 });
    expect(s.link!.A).toBe(0);
    expect(s.notice.text).toContain("不能動");
  });

  it("單行道只能從一邊進入", () => {
    const tile = { ports: [0, 2] as [Edge, Edge], only: 0 as Edge };
    expect(canEnter(tile, 0)).toBe(true);
    expect(canEnter(tile, 2)).toBe(false);
  });

  it("伺服器和手機分段計算的結果相同", () => {
    const a = relay(9);
    connect(a);
    const b = structuredClone(a);
    advance(a, 9000);
    for (let t = 0; t <= 9000; t += 17) advance(b, t);
    advance(b, 9000);
    expect(b).toEqual(a);
  });
});

describe("拼路解謎", () => {
  it.each(LEVELS.map((l, i) => [i, l.name] as const))("第 %i 關「%s」的最少步數正確", (i) => {
    const level = LEVELS[i];
    const queue = [{ slot: "A" as Slot, segment: 0, key: false, moves: 0 }];
    const seen = new Set<string>();
    let best = Infinity;
    while (queue.length) {
      const at = queue.shift()!;
      const here = level.tiles[at.slot][at.segment];
      const key = at.key || here.mark === "key";
      const id = `${at.slot}${at.segment}${key}`;
      if (seen.has(id)) continue;
      seen.add(id);
      if (here.mark === "goal" && (!level.locked || key)) {
        best = at.moves;
        break;
      }
      const other = otherSlot(at.slot);
      for (const color of Object.values(here.ports)) {
        level.tiles[other].forEach((s, segment) => {
          if (Object.values(s.ports).includes(color)) queue.push({ slot: other, segment, key, moves: at.moves + 1 });
        });
      }
    }
    expect(level.tiles.A[0].mark).toBe("start");
    expect(best).toBe(level.par);
  });

  it("顏色不同走不過去，相同就走到終點並進入下一關", () => {
    const s = createGame("puzzle", 0, 1, { solo: false }) as PuzzleState;
    act(s, { type: "link", A: 1, B: 0 });
    expect(s.walk).toBeNull();
    expect(s.notice.text).toContain("顏色不同");
    act(s, { type: "link", A: 1, B: 3 });
    advance(s, 3000);
    expect(s).toMatchObject({ holder: "B", moves: 1, phase: "won" });
    act(s, { type: "next" });
    expect(s).toMatchObject({ level: 1, holder: "A", phase: "playing", moves: 0, link: null });
    expect(segmentAt(LEVELS[1].tiles.A, 1)).toBe(1);
  });
});

describe("坦克對戰", () => {
  it.each(EDGES.flatMap((a) => EDGES.map((b) => [a, b] as const)))("砲彈從 A 第 %i 邊垂直射出，從 B 第 %i 邊垂直射入", (a, b) => {
    const s = tank();
    act(s, { type: "link", A: a, B: b });
    const out = edgePoint(a);
    const shell: Shell = { slot: "A", owner: "A", x: out.x, y: out.y, vx: (out.x - W / 2) * 2, vy: (out.y - H / 2) * 2, life: 1 };
    const speed = Math.hypot(shell.vx, shell.vy);
    expect(passThrough(s, shell, a)).toBe(true);
    const into = edgePoint(b);
    expect(shell).toMatchObject({ slot: "B", x: into.x, y: into.y });
    // 進入後應該朝地圖中心飛。
    const dot = shell.vx * (W / 2 - into.x) + shell.vy * (H / 2 - into.y);
    expect(dot / (speed * Math.hypot(W / 2 - into.x, H / 2 - into.y))).toBeCloseTo(1);
    // 再飛回去應該回到原點、方向相反。
    shell.vx = -shell.vx;
    shell.vy = -shell.vy;
    expect(passThrough(s, shell, b)).toBe(true);
    expect(shell.vx).toBeCloseTo(-(out.x - W / 2) * 2);
    expect(shell.vy).toBeCloseTo(-(out.y - H / 2) * 2);
  });

  it("缺口以外的地方會反彈", () => {
    const s = tank();
    act(s, { type: "link", A: 1, B: 3 });
    const shell: Shell = { slot: "A", owner: "A", x: W, y: 20, vx: 90, vy: 0, life: 1 };
    expect(passThrough(s, shell, 1)).toBe(false);
  });

  it("打中三次獲勝", () => {
    const s = tank();
    act(s, { type: "link", A: 0, B: 2 });
    let now = 0;
    while (s.phase === "playing" && now < 30_000) {
      fire(s, "A", 0, -1);
      now += 100;
      advance(s, now);
    }
    expect(s).toMatchObject({ phase: "won", winner: "A" });
    expect(s.tanks.B.hp).toBe(0);
  });

  it("對手轉開缺口後就打不到", () => {
    const s = tank();
    act(s, { type: "link", A: 0, B: 2 });
    act(s, { type: "link", A: 1, B: 2 });
    let now = 0;
    while (now < 12_000) {
      fire(s, "A", 0, -1);
      now += 100;
      advance(s, now);
    }
    expect(s.tanks.B.hp).toBe(3);
  });

  it("電腦對手會移動和開砲，坦克不會跑出地圖", () => {
    const s = tank(true, 5);
    let fired = 0;
    for (let t = 0; t < 60_000 && s.phase === "playing"; t += 100) {
      advance(s, t);
      fired += s.shells.filter((x) => x.owner === "B").length;
      const b = s.tanks.B;
      expect(b.x >= 0 && b.x <= W && b.y >= 0 && b.y <= H).toBe(true);
    }
    expect(fired).toBeGreaterThan(0);
  });
});

describe("Linker", () => {
  const cross = (edge: Edge, direction: number, t: number) => ({ edge, direction, t, startedAt: t, speed: 800, distance: 2 });

  it("不論滑動方向和送達順序，都回報相接的兩邊", () => {
    const l = new Linker();
    expect(l.crossing("B", "entry", cross(3, 90, 1060), 1100)).toBeNull();
    expect(l.crossing("A", "exit", cross(1, 90, 1000), 1120)).toEqual({ A: 1, B: 3 });
    expect(l.crossing("B", "exit", cross(0, 0, 5000), 5010)).toBeNull();
    expect(l.crossing("A", "entry", cross(2, 0, 5050), 5100)).toEqual({ A: 2, B: 0 });
  });

  it("兩支手機各點一邊也能接上", () => {
    const l = new Linker();
    expect(l.tap("A", 1, 0)).toBeNull();
    expect(l.tap("B", 2, 3000)).toEqual({ A: 1, B: 2 });
    expect(l.tap("A", 0, 10_000)).toBeNull();
    expect(l.tap("B", 0, 20_000)).toBeNull();
  });
});
