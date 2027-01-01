import { edgePoint, H, W } from "../../shared/games/common.ts";
import { canEnter, relayReady, roadPoint, type RelayState } from "../../shared/games/relay.ts";
import type { Slot } from "../../shared/session.ts";
import type { Edge } from "../../shared/swipe.ts";
import { DANGER, INK, PAPER, pathArrow, ROAD, scatter, type TileView } from "./tile.ts";

const center = { x: W / 2, y: H / 2 };
const EDGES: Edge[] = [0, 1, 2, 3];

export function drawRelay(v: TileView, s: RelayState, slot: Slot): void {
  const { ctx } = v;
  const tile = s.tiles[slot];
  const holding = s.holder === slot;
  ctx.fillStyle = holding ? "#1d3d34" : "#1a332f";
  ctx.fillRect(0, 0, v.w, v.h);

  // 每次換新路，樹的位置也跟著換，看得出這是新的一塊。
  const seed = (slot === "A" ? 3 : 8) + Math.floor((s.crossed + (slot === "A" ? 1 : 0)) / 2) * 5;
  for (const t of scatter(seed, 26)) {
    const sway = Math.sin(v.time * 1.2 + t.v * 9) * 2;
    v.sprite(t, v.upright + sway, (c) => {
      const size = 5 + t.v * 5;
      c.fillStyle = "#142b26";
      c.beginPath();
      c.ellipse(0, size * 0.7, size * 0.8, size * 0.28, 0, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = t.v > 0.5 ? "#2f6350" : "#285646";
      for (const k of [0, 1]) {
        c.beginPath();
        c.moveTo(0, -size * (1.3 - k * 0.55));
        c.lineTo(size * (0.6 + k * 0.2), size * (0.1 + k * 0.5));
        c.lineTo(-size * (0.6 + k * 0.2), size * (0.1 + k * 0.5));
        c.fill();
      }
    });
  }

  const [a, b] = tile.ports;
  const lit = holding || relayReady(s);
  v.road(edgePoint(a), center, edgePoint(b), 27, "#142b26");
  v.road(edgePoint(a), center, edgePoint(b), 22, lit ? "#d9b56a" : "#a98f5f");
  v.road(edgePoint(a), center, edgePoint(b), 1.6, lit ? "#f6dca0" : "#c4ad7c", [6, 6]);

  if (tile.only !== null) {
    const out = tile.only === a ? b : a;
    for (const p of [0.25, 0.5, 0.75]) {
      const here = roadPoint(tile.only, out, p);
      const ahead = roadPoint(tile.only, out, p + 0.02);
      const deg = (Math.atan2(ahead.x - here.x, -(ahead.y - here.y)) * 180) / Math.PI;
      const pulse = 0.5 + 0.5 * Math.sin(v.time * 5 - p * 8);
      v.sprite(here, deg, (c) => {
        c.globalAlpha = 0.45 + pulse * 0.55;
        pathArrow(c, 6, "#8a3d1e");
      });
    }
  }

  const pulse = 0.55 + 0.45 * Math.sin(v.time * 5);
  if (holding) {
    drawMonster(v, s);
    drawRunner(v, s);
    if (s.phase === "playing" && !relayReady(s)) {
      ctx.globalAlpha = pulse;
      v.edgeBar(s.exit, s.progress > 0.7 ? DANGER : ROAD, 4);
      ctx.globalAlpha = 1;
    }
  } else if (s.phase === "playing") {
    for (const e of EDGES) {
      if (canEnter(tile, e)) v.edgeBar(e, ROAD, 3, 22);
      else if (tile.ports.includes(e)) v.edgeBar(e, DANGER, 3, 22);
    }
  }
}

function drawRunner(v: TileView, s: RelayState): void {
  const p = roadPoint(s.entry, s.exit, s.progress);
  const moving = s.progress < 1 && s.phase === "playing";
  const fast = relayReady(s);
  const hop = moving ? Math.abs(Math.sin(v.time * (fast ? 16 : 9))) * 2.4 : 0;
  v.glow(p, 42, "#ffe3a0", 0.5);
  v.sprite(p, v.upright, (c) => {
    c.fillStyle = "rgba(16,32,29,.35)";
    c.beginPath();
    c.ellipse(0, 7, 6.5, 2.6, 0, 0, Math.PI * 2);
    c.fill();
    c.translate(0, -hop);
    c.fillStyle = "#e4573d";
    c.beginPath();
    c.roundRect(-5.5, -3, 11, 10.5, 4.5);
    c.fill();
    c.fillStyle = "#ffe1bd";
    c.beginPath();
    c.arc(0, -6.5, 5.6, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#e4573d";
    c.beginPath();
    c.arc(0, -7.6, 5.9, Math.PI, 0);
    c.fill();
    c.fillStyle = INK;
    for (const x of [-2, 2]) {
      c.beginPath();
      c.arc(x, -5.6, 0.95, 0, Math.PI * 2);
      c.fill();
    }
  });
}

function drawMonster(v: TileView, s: RelayState): void {
  const at = s.progress - s.gap;
  if (at < -0.12) return;
  const p = roadPoint(s.entry, s.exit, Math.max(0, at));
  const wobble = Math.sin(v.time * 7);
  v.glow(p, 40, "#b26bff", 0.45);
  v.sprite(p, v.upright + wobble * 4, (c) => {
    c.fillStyle = "#4b2a73";
    c.beginPath();
    const spikes = 11;
    for (let i = 0; i < spikes * 2; i++) {
      const r = i % 2 ? 9.5 : 13 + wobble;
      const a = (i / (spikes * 2)) * Math.PI * 2;
      c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    c.fill();
    c.fillStyle = PAPER;
    for (const x of [-4, 4]) {
      c.beginPath();
      c.arc(x, -2, 3.3, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = INK;
    for (const x of [-3.6, 4.4]) {
      c.beginPath();
      c.arc(x, -1.6, 1.5, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = DANGER;
    c.beginPath();
    c.ellipse(0, 5, 4.5, 2 + Math.abs(wobble), 0, 0, Math.PI * 2);
    c.fill();
  });
}
