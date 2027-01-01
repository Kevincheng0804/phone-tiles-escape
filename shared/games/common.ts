import { wrapQuarter } from "../angle.ts";
import type { Slot } from "../session.ts";
import type { Edge } from "../swipe.ts";

/** 每塊地圖（一支手機）的座標範圍，直放時寬 100、高 180。 */
export const W = 100;
export const H = 180;

export interface Vec {
  x: number;
  y: number;
}

/** 兩支手機各用哪一邊相接。 */
export interface Link {
  A: Edge;
  B: Edge;
  /** 每次重新接上就加一，讓手機知道要重設轉向的基準。 */
  id: number;
}

export interface BaseState {
  /** 這份狀態算到哪個時間（毫秒）。 */
  t: number;
  /** 亂數種子，放在狀態裡，兩支手機才會算出一樣的結果。 */
  rng: number;
  paused: boolean;
  link: Link | null;
  links: number;
  notice: { id: number; text: string };
  phase: "playing" | "won" | "lost";
}

export function baseState(now: number, seed: number): BaseState {
  return {
    t: now,
    rng: seed >>> 0,
    paused: false,
    link: null,
    links: 0,
    notice: { id: 0, text: "" },
    phase: "playing",
  };
}

export function say(s: BaseState, text: string): void {
  s.notice = { id: s.notice.id + 1, text };
}

/** mulberry32：結果只取決於狀態裡的種子。 */
export function rand(s: BaseState): number {
  s.rng = (s.rng + 0x6d2b79f5) >>> 0;
  let z = s.rng;
  z = Math.imul(z ^ (z >>> 15), z | 1);
  z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
  return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
}

export const pick = <T>(s: BaseState, list: readonly T[]): T => list[Math.floor(rand(s) * list.length)];

/** 某一邊上的點；u 是離中央多遠，順時針為正。 */
export function edgePoint(edge: Edge, u = 0): Vec {
  switch (edge) {
    case 0:
      return { x: W / 2 + u, y: 0 };
    case 1:
      return { x: W, y: H / 2 + u };
    case 2:
      return { x: W / 2 - u, y: H };
    case 3:
      return { x: 0, y: H / 2 - u };
  }
}

/** 從上方看，B 相對於 A 順時針轉了幾格。 */
export const relativeQuarter = (link: Link): number => wrapQuarter(link.A + 2 - link.B);

/** 從 a 經過 mid 到 b 的平滑曲線。 */
export function curve(a: Vec, mid: Vec, b: Vec, p: number): Vec {
  const q = 1 - p;
  return {
    x: q * q * a.x + 2 * q * p * mid.x + p * p * b.x,
    y: q * q * a.y + 2 * q * p * mid.y + p * p * b.y,
  };
}

export type Action =
  | { type: "link"; A: Edge; B: Edge }
  | { type: "turn"; slot: Slot; quarters: number }
  | { type: "move"; slot: Slot; x: number; y: number }
  | { type: "fire"; slot: Slot; dx: number; dy: number }
  | { type: "next" };

export interface Options {
  /** 單機試玩時，B 由電腦操作或由同一人操作，節奏也比較快。 */
  solo: boolean;
}
