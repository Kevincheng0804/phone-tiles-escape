import { wrapQuarter } from "../angle.ts";
import { otherSlot, type Slot } from "../session.ts";
import type { Edge } from "../swipe.ts";
import { say, type Action, type Options } from "./common.ts";
import { createPuzzle, LEVELS, puzzleLinked, stepPuzzle, type PuzzleState } from "./puzzle.ts";
import { createRelay, relayLinked, stepRelay, type RelayState } from "./relay.ts";
import { createTank, fire, moveTank, stepTank, type TankState } from "./tank.ts";

export type GameState = RelayState | PuzzleState | TankState;
export type GameId = GameState["game"];

export const GAMES: Record<GameId, { name: string; tagline: string; duo: string; solo: string }> = {
  relay: {
    name: "接力逃脫",
    tagline: "角色不會停下來。搶在怪物追上之前，把下一段路接好。",
    duo: "角色走到哪支手機，那支就不能動。把另一支搬到前面，亮邊貼好，滑一下接上。",
    solo: "拖曳沒有角色的那塊地圖，放到角色前方。點一下可以轉 90 度。",
  },
  puzzle: {
    name: "拼路解謎",
    tagline: "只有同色的路口能接在一起。不限時間，找出最少的步數。",
    duo: "把同色的路口貼在一起，滑一下，角色就會走過去。",
    solo: "拖曳沒有角色的那塊地圖，讓同色的路口相接。點一下可以轉 90 度。",
  },
  tank: {
    name: "坦克對戰",
    tagline: "砲彈只能從兩機相接的缺口飛過去。轉動手機，就能關上或打開缺口。",
    duo: "點地面移動。從坦克往外拖曳再放開就會開砲。突然轉動手機可以躲開攻擊。",
    solo: "點地面移動。從坦克往外拖曳再放開就會開砲。按「轉手機」改變缺口的位置。",
  },
};

export const isGameId = (v: unknown): v is GameId => typeof v === "string" && Object.hasOwn(GAMES, v);

export function createGame(game: GameId, now: number, seed: number, options: Options): GameState {
  if (game === "relay") return createRelay(now, seed, options);
  if (game === "puzzle") return createPuzzle(now, seed);
  return createTank(now, seed, options);
}

/** 固定的計算間隔，讓伺服器和手機從同一份狀態算出相同結果。 */
const STEP_MS = 20;

/** 把狀態往前算到 now。 */
export function advance(s: GameState, now: number): void {
  if (s.paused || s.phase !== "playing") {
    s.t = Math.max(s.t, now);
    return;
  }
  // 離開太久就不補算，直接從現在繼續。
  if (now - s.t > 10_000) s.t = now - STEP_MS;
  while (s.t + STEP_MS <= now && s.phase === "playing") {
    s.t += STEP_MS;
    if (s.game === "relay") stepRelay(s, STEP_MS / 1000);
    else if (s.game === "puzzle") stepPuzzle(s, STEP_MS / 1000);
    else stepTank(s, STEP_MS / 1000);
  }
}

/** 沒有角色、可以自由移動的手機；坦克對戰兩支都能動。 */
export const freeSlot = (s: GameState): Slot | null => (s.game === "tank" ? null : otherSlot(s.holder));

export function act(s: GameState, action: Action): void {
  if (action.type === "next") {
    if (s.game === "puzzle" && s.phase === "won" && s.level + 1 < LEVELS.length) {
      Object.assign(s, createPuzzle(s.t, s.rng, s.level + 1), { links: s.links });
    }
    return;
  }
  if (s.phase !== "playing" || s.paused) return;
  switch (action.type) {
    case "link":
      s.links++;
      s.link = { A: action.A, B: action.B, id: s.links };
      linked(s);
      break;
    case "turn": {
      if (!s.link) return;
      const free = freeSlot(s);
      if (free && action.slot !== free) return say(s, "角色所在的手機不能動");
      // 手機原地順時針轉一格，朝向鄰機的就變成逆時針方向的前一邊。
      s.link = { ...s.link, [action.slot]: wrapQuarter(s.link[action.slot] - action.quarters) as Edge };
      linked(s);
      break;
    }
    case "move":
      if (s.game === "tank") moveTank(s, action.slot, action.x, action.y);
      break;
    case "fire":
      if (s.game === "tank") fire(s, action.slot, action.dx, action.dy);
      break;
  }
}

function linked(s: GameState): void {
  if (s.game === "relay") relayLinked(s);
  else if (s.game === "puzzle") puzzleLinked(s);
  else say(s, "缺口的位置改變了");
}
