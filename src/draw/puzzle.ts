import { curve, edgePoint, H, W, type Vec } from "../../shared/games/common.ts";
import { LEVELS, nodeOf, type Color, type PuzzleState, type Segment } from "../../shared/games/puzzle.ts";
import type { Slot } from "../../shared/session.ts";
import type { Edge } from "../../shared/swipe.ts";
import { INK, PAPER, type TileView } from "./tile.ts";

const COLORS: Record<Color, string> = { r: "#ff7f66", b: "#62b8ff", g: "#77d98b", y: "#ffd257" };

/** 顏色之外再加上形狀，分不清顏色也能玩。 */
function symbol(c: CanvasRenderingContext2D, color: Color, size: number): void {
  c.beginPath();
  if (color === "r") c.arc(0, 0, size, 0, Math.PI * 2);
  else if (color === "b") c.rect(-size * 0.88, -size * 0.88, size * 1.76, size * 1.76);
  else {
    const n = color === "g" ? 3 : 4;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      c.lineTo(Math.cos(a) * size * 1.2, Math.sin(a) * size * 1.2);
    }
  }
  c.fill();
}

/** 從邊緣走到停留點的曲線控制點：先垂直進入，再彎過去。 */
function bend(edge: Edge, node: Vec): Vec {
  const e = edgePoint(edge);
  return edge % 2 === 0 ? { x: e.x, y: node.y } : { x: node.x, y: e.y };
}

export function drawPuzzle(v: TileView, s: PuzzleState, slot: Slot): void {
  const { ctx } = v;
  const level = LEVELS[s.level];
  const holding = s.holder === slot;
  ctx.fillStyle = holding ? "#274a5c" : "#21404f";
  ctx.fillRect(0, 0, v.w, v.h);
  ctx.fillStyle = "rgba(255,255,255,.05)";
  for (let x = 10; x < W; x += 16) for (let y = 10; y < H; y += 16) v.circle({ x, y }, 0.9, "rgba(255,255,255,.07)");

  const segments = level.tiles[slot];
  for (const [i, segment] of segments.entries()) {
    const node = nodeOf(segment);
    const active = holding && i === s.segment;
    const ports = Object.entries(segment.ports).map(([e, color]) => [Number(e) as Edge, color] as const);
    for (const [e] of ports) v.road(edgePoint(e), bend(e, node), node, 20, "#18313d");
    for (const [e] of ports) v.road(edgePoint(e), bend(e, node), node, 15, active ? PAPER : "#b9c6c4");
    for (const [e, color] of ports) {
      v.edgeBar(e, COLORS[color], 5, 20);
      v.sprite(v.inside(e, 15), v.upright, (c) => {
        c.fillStyle = INK;
        c.beginPath();
        c.arc(0, 0, 9, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = COLORS[color];
        symbol(c, color, 5);
      });
    }
    drawMark(v, s, segment, node, level.locked);
  }

  const walker = walkerAt(s, slot);
  if (walker) drawExplorer(v, walker, !!s.walk, s.hasKey);
}

function walkerAt(s: PuzzleState, slot: Slot): Vec | null {
  const { tiles } = LEVELS[s.level];
  const at = (segment: Segment, edge: Edge, p: number) => {
    const node = nodeOf(segment);
    return curve(edgePoint(edge), bend(edge, node), node, p);
  };
  const here = tiles[s.holder][s.segment];
  if (!s.walk) return s.holder === slot ? nodeOf(here) : null;
  const p = s.walk.progress * 2;
  if (p < 1) return s.holder === slot ? at(here, s.walk.from, 1 - p) : null;
  return s.holder === slot ? null : at(tiles[slot][s.walk.segment], s.walk.to, p - 1);
}

function drawMark(v: TileView, s: PuzzleState, segment: Segment, node: Vec, locked: boolean): void {
  const beat = Math.sin(v.time * 3) * 1.2;
  if (segment.mark === "goal") {
    const shut = locked && !s.hasKey;
    v.glow(node, 34, shut ? "#8fa3a8" : "#fff2b8", 0.5);
    v.sprite(node, v.upright, (c) => {
      c.fillStyle = INK;
      c.beginPath();
      c.arc(0, 0, 13, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = shut ? "#a9b7ba" : "#ffd257";
      if (shut) {
        c.beginPath();
        c.roundRect(-6, -2, 12, 9, 2);
        c.fill();
        c.strokeStyle = "#a9b7ba";
        c.lineWidth = 2;
        c.beginPath();
        c.arc(0, -2.5, 4, Math.PI, 0);
        c.stroke();
      } else {
        c.beginPath();
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
          const r = i % 2 ? 4 : 9 + beat * 0.5;
          c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        c.fill();
      }
    });
  } else if (segment.mark === "key" && !s.hasKey) {
    v.glow(node, 30, "#fff2b8", 0.5);
    v.sprite({ x: node.x, y: node.y + beat }, -35, drawKey);
  } else if (Object.keys(segment.ports).length === 1 && !segment.mark) {
    v.circle(node, 6, "#18313d");
  }
}

function drawKey(c: CanvasRenderingContext2D): void {
  c.strokeStyle = INK;
  c.lineWidth = 7;
  c.lineCap = "round";
  const shape = () => {
    c.beginPath();
    c.arc(-5, 0, 4.2, 0, Math.PI * 2);
    c.moveTo(-0.8, 0);
    c.lineTo(10, 0);
    c.moveTo(6.5, 0);
    c.lineTo(6.5, 4);
    c.moveTo(10, 0);
    c.lineTo(10, 4);
    c.stroke();
  };
  shape();
  c.strokeStyle = "#ffd257";
  c.lineWidth = 3;
  shape();
}

function drawExplorer(v: TileView, p: Vec, moving: boolean, hasKey: boolean): void {
  const hop = moving ? Math.abs(Math.sin(v.time * 12)) * 2.5 : Math.sin(v.time * 2.5) * 0.6;
  v.sprite(p, v.upright, (c) => {
    c.fillStyle = "rgba(16,32,29,.3)";
    c.beginPath();
    c.ellipse(0, 9, 7, 2.6, 0, 0, Math.PI * 2);
    c.fill();
    c.translate(0, -hop);
    c.fillStyle = "#f08a24";
    c.beginPath();
    c.roundRect(-8, -9, 16, 18, 8);
    c.fill();
    c.fillStyle = "#fff6e6";
    c.beginPath();
    c.ellipse(0, -2, 5.6, 5, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = INK;
    for (const x of [-2.2, 2.2]) {
      c.beginPath();
      c.arc(x, -2.4, 1.1, 0, Math.PI * 2);
      c.fill();
    }
    if (hasKey) {
      c.translate(9, 4);
      c.scale(0.5, 0.5);
      c.rotate(-0.6);
      drawKey(c);
    }
  });
}

