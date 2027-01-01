import { otherSlot, type Slot } from "../session.ts";
import type { Edge } from "../swipe.ts";
import { baseState, edgePoint, H, say, W, type BaseState, type Vec } from "./common.ts";

/** 拼路解謎：只有同色的出入口能接在一起，找出走到終點的順序。 */
export type Color = "r" | "b" | "g" | "y";

export interface Segment {
  ports: Partial<Record<Edge, Color>>;
  mark?: "start" | "goal" | "key";
}

export interface Level {
  name: string;
  tiles: Record<Slot, Segment[]>;
  /** 終點是否要先拿到鑰匙。 */
  locked: boolean;
  /** 最少要接幾次。 */
  par: number;
}

export const LEVELS: Level[] = [
  {
    name: "同色相接",
    tiles: {
      A: [{ ports: { 1: "r" }, mark: "start" }],
      B: [{ ports: { 3: "r" }, mark: "goal" }, { ports: { 0: "b" } }],
    },
    locked: false,
    par: 1,
  },
  {
    name: "走過去再走回來",
    tiles: {
      A: [{ ports: { 0: "r" }, mark: "start" }, { ports: { 1: "b" }, mark: "goal" }],
      B: [{ ports: { 1: "b", 2: "r" } }, { ports: { 3: "g" } }],
    },
    locked: false,
    par: 2,
  },
  {
    name: "岔路",
    tiles: {
      A: [{ ports: { 3: "r", 0: "y" }, mark: "start" }, { ports: { 1: "b", 2: "g" } }],
      B: [{ ports: { 0: "r" } }, { ports: { 1: "y", 2: "b" } }, { ports: { 3: "g" }, mark: "goal" }],
    },
    locked: false,
    par: 3,
  },
  {
    name: "先拿鑰匙",
    tiles: {
      A: [{ ports: { 0: "r", 1: "b" }, mark: "start" }, { ports: { 2: "g" }, mark: "goal" }],
      B: [{ ports: { 2: "r" }, mark: "key" }, { ports: { 3: "b", 0: "g" } }],
    },
    locked: true,
    par: 4,
  },
  {
    name: "兩個藍色",
    tiles: {
      A: [
        { ports: { 3: "r" }, mark: "start" },
        { ports: { 0: "b", 1: "y" } },
        { ports: { 2: "y" }, mark: "goal" },
      ],
      B: [{ ports: { 1: "r", 2: "b" } }, { ports: { 0: "b" }, mark: "key" }, { ports: { 3: "y" } }],
    },
    locked: true,
    par: 6,
  },
];

export interface PuzzleState extends BaseState {
  game: "puzzle";
  level: number;
  holder: Slot;
  segment: number;
  /** 正在走向另一支手機；progress 超過 0.5 就已經跨過去。 */
  walk: { from: Edge; to: Edge; segment: number; progress: number } | null;
  hasKey: boolean;
  moves: number;
}

const WALK_SECONDS = 1.6;

export function createPuzzle(now: number, seed: number, level = 0): PuzzleState {
  return {
    ...baseState(now, seed),
    game: "puzzle",
    level,
    holder: "A",
    segment: 0,
    walk: null,
    hasKey: false,
    moves: 0,
  };
}

const edgesOf = (segment: Segment): Edge[] => Object.keys(segment.ports).map((e) => Number(e) as Edge);

export const segmentAt = (segments: Segment[], edge: Edge): number =>
  segments.findIndex((s) => s.ports[edge] !== undefined);

/** 角色停留的位置。 */
export function nodeOf(segment: Segment): Vec {
  const points = edgesOf(segment).map((e) => edgePoint(e));
  if (points.length === 1) return { x: (points[0].x + W / 2) / 2, y: (points[0].y + H / 2) / 2 };
  return {
    x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
    y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
  };
}

export function stepPuzzle(s: PuzzleState, dt: number): void {
  if (!s.walk) return;
  s.walk.progress += dt / WALK_SECONDS;
  if (s.walk.progress < 1) return;
  const level = LEVELS[s.level];
  s.holder = otherSlot(s.holder);
  s.segment = s.walk.segment;
  s.walk = null;
  const { mark } = level.tiles[s.holder][s.segment];
  if (mark === "key" && !s.hasKey) {
    s.hasKey = true;
    say(s, "拿到鑰匙了");
  } else if (mark === "goal") {
    if (level.locked && !s.hasKey) say(s, "終點鎖著，先去找鑰匙");
    else s.phase = "won";
  }
}

export function puzzleLinked(s: PuzzleState): void {
  if (s.walk) return;
  const { tiles } = LEVELS[s.level];
  const other = otherSlot(s.holder);
  const from = s.link![s.holder];
  const to = s.link![other];
  const mine = tiles[s.holder][s.segment].ports[from];
  const segment = segmentAt(tiles[other], to);
  if (!mine) return say(s, "角色走不到這一邊");
  if (segment < 0) return say(s, "對面沒有路");
  if (tiles[other][segment].ports[to] !== mine) return say(s, "顏色不同，接不起來");
  s.moves++;
  s.walk = { from, to, segment, progress: 0 };
}
