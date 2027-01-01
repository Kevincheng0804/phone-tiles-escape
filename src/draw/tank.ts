import { ROCKS, TANK, type TankState } from "../../shared/games/tank.ts";
import type { Slot } from "../../shared/session.ts";
import type { Edge } from "../../shared/swipe.ts";
import { type Vec } from "../../shared/games/common.ts";
import { INK, PAPER, scatter, type TileView } from "./tile.ts";

export const TEAM: Record<Slot, string> = { A: "#ffc94d", B: "#62b8ff" };
const EDGES: Edge[] = [0, 1, 2, 3];

/** aim 是正在瞄準的位置，只有自己的手機會畫。 */
export function drawTank(v: TileView, s: TankState, slot: Slot, aim: Vec | null): void {
  const { ctx } = v;
  ctx.fillStyle = slot === "A" ? "#6d6242" : "#4b6068";
  ctx.fillRect(0, 0, v.w, v.h);
  for (const p of scatter(slot === "A" ? 4 : 11, 40)) v.circle(p, 0.8 + p.v, "rgba(0,0,0,.13)");

  for (const e of EDGES) v.edgeBar(e, "#2b2a25", 4);
  if (s.link) {
    const open = s.link[slot];
    v.edgeBar(open, slot === "A" ? "#6d6242" : "#4b6068", 4, TANK.gapHalf);
    ctx.globalAlpha = 0.5 + 0.3 * Math.sin(v.time * 4);
    v.edgeBar(open, PAPER, 1.6, TANK.gapHalf);
    ctx.globalAlpha = 1;
  }

  for (const r of ROCKS) {
    v.circle({ x: r.x + 1, y: r.y + 2 }, r.r, "rgba(0,0,0,.28)");
    v.circle(r, r.r, "#8d8a80");
    v.circle({ x: r.x - r.r * 0.22, y: r.y - r.r * 0.2 }, r.r * 0.62, "#a9a69a");
  }

  const tank = s.tanks[slot];
  if (tank.goal) {
    ctx.globalAlpha = 0.6;
    v.circle(tank.goal, 2.5, TEAM[slot]);
    ctx.globalAlpha = 1;
  }
  let facing = tank.facing;
  if (aim) {
    const [a, b] = [v.at(tank), v.at(aim)];
    facing = (Math.atan2(b.x - a.x, -(b.y - a.y)) * 180) / Math.PI;
    for (let i = 1; i <= 7; i++) {
      const k = 14 + i * 8;
      v.sprite(tank, facing, (c) => {
        c.fillStyle = tank.reload > 0 ? "rgba(255,255,255,.3)" : PAPER;
        c.beginPath();
        c.arc(0, -k, 1.3, 0, Math.PI * 2);
        c.fill();
      });
    }
  }
  const blink = tank.safe > 0 && Math.sin(v.time * 30) > 0;
  if (tank.hp > 0 && !blink) drawBody(v, tank, facing, TEAM[slot]);

  for (const shell of s.shells) {
    if (shell.slot !== slot) continue;
    v.glow(shell, 11, TEAM[shell.owner], 0.8);
    v.circle(shell, 2.6, INK);
    v.circle(shell, 1.7, TEAM[shell.owner]);
  }

  for (let i = 0; i < TANK.hp; i++) {
    v.sprite({ x: 42 + i * 8, y: tank.y > 150 ? tank.y - 15 : tank.y + 15 }, 0, (c) => {
      c.translate((tank.x - 50) * (v.w / 100 / v.s), 0);
      c.fillStyle = i < tank.hp ? "#ff7f66" : "rgba(0,0,0,.35)";
      c.beginPath();
      c.arc(0, 0, 2.3, 0, Math.PI * 2);
      c.fill();
    });
  }
}

function drawBody(v: TileView, p: Vec, facing: number, color: string): void {
  v.sprite(p, facing, (c) => {
    c.fillStyle = "rgba(0,0,0,.3)";
    c.beginPath();
    c.roundRect(-8, -7, 18, 19, 3);
    c.fill();
    c.fillStyle = INK;
    c.beginPath();
    c.roundRect(-9, -9, 5, 18, 2);
    c.roundRect(4, -9, 5, 18, 2);
    c.fill();
    c.fillStyle = color;
    c.beginPath();
    c.roundRect(-6, -7.5, 12, 15, 3);
    c.fill();
    c.fillStyle = INK;
    c.fillRect(-1.9, -14, 3.8, 13);
    c.beginPath();
    c.arc(0, 0, 4.6, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = color;
    c.beginPath();
    c.arc(0, 0, 2.9, 0, Math.PI * 2);
    c.fill();
  });
}
