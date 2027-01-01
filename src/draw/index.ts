import type { GameState } from "../../shared/games/index.ts";
import type { Vec } from "../../shared/games/common.ts";
import type { Slot } from "../../shared/session.ts";
import { drawPuzzle } from "./puzzle.ts";
import { drawRelay } from "./relay.ts";
import { drawTank } from "./tank.ts";
import type { TileView } from "./tile.ts";

export function drawTile(v: TileView, s: GameState, slot: Slot, aim: Vec | null): void {
  if (s.game === "relay") drawRelay(v, s, slot);
  else if (s.game === "puzzle") drawPuzzle(v, s, slot);
  else drawTank(v, s, slot, aim);
}
