import type { Crossing, Edge } from "./swipe.ts";
import type { Slot } from "./session.ts";
import type { GameId, GameState } from "./games/index.ts";

export type GameClientMessage =
  | { type: "ping"; t0: number }
  | { type: "ready" }
  | { type: "crossing"; kind: "exit" | "entry"; crossing: Crossing }
  | { type: "tap-edge"; edge: Edge }
  | { type: "turn"; quarters: number }
  | { type: "move"; x: number; y: number }
  | { type: "fire"; dx: number; dy: number }
  | { type: "next" }
  | { type: "restart" };

export type GameServerMessage =
  | { type: "pong"; t0: number; serverTime: number }
  | {
      type: "state";
      you: Slot;
      online: Record<Slot, boolean>;
      ready: Record<Slot, boolean>;
      game: GameId;
      state: GameState | null;
    };
