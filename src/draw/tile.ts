import { edgePoint, H, W, type Vec } from "../../shared/games/common.ts";
import type { Edge } from "../../shared/swipe.ts";

export const INK = "#10201d";
export const PAPER = "#f4f1e4";
export const ROAD = "#ffc94d";
export const SKY = "#6fd3ff";
export const DANGER = "#ff7f66";

/**
 * 一塊地圖的畫布。位置依手機比例拉伸，讓路口永遠落在螢幕邊緣中央；
 * 角色等圖案用同一個縮放比例，才不會變形。
 */
export class TileView {
  readonly s: number;
  constructor(
    readonly ctx: CanvasRenderingContext2D,
    readonly w: number,
    readonly h: number,
    /** 動畫用的秒數。 */
    readonly time: number,
    /** 讓角色保持直立要轉的角度；單機試玩時地圖會轉，角色不該跟著躺平。 */
    readonly upright = 0,
  ) {
    this.s = Math.min(w / W, h / H);
  }

  at(p: Vec): Vec {
    return { x: (p.x * this.w) / W, y: (p.y * this.h) / H };
  }

  circle(p: Vec, r: number, fill: string): void {
    const q = this.at(p);
    this.ctx.fillStyle = fill;
    this.ctx.beginPath();
    this.ctx.arc(q.x, q.y, r * this.s, 0, Math.PI * 2);
    this.ctx.fill();
  }

  glow(p: Vec, r: number, color: string, alpha: number): void {
    const q = this.at(p);
    const g = this.ctx.createRadialGradient(q.x, q.y, 0, q.x, q.y, r * this.s);
    g.addColorStop(0, color);
    g.addColorStop(1, "transparent");
    this.ctx.save();
    this.ctx.globalAlpha = alpha;
    this.ctx.fillStyle = g;
    this.ctx.fillRect(q.x - r * this.s, q.y - r * this.s, 2 * r * this.s, 2 * r * this.s);
    this.ctx.restore();
  }

  /** 從 a 經過 mid 到 b 的線條。 */
  road(a: Vec, mid: Vec, b: Vec, width: number, color: string, dash: number[] = []): void {
    const [p, m, q] = [this.at(a), this.at(mid), this.at(b)];
    const { ctx } = this;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width * this.s;
    ctx.lineCap = dash.length ? "butt" : "round";
    ctx.setLineDash(dash.map((d) => d * this.s));
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.quadraticCurveTo(m.x, m.y, q.x, q.y);
    ctx.stroke();
    ctx.restore();
  }

  /** 以 p 為中心、順時針轉 deg 度，用圖案的縮放比例作畫。 */
  sprite(p: Vec, deg: number, draw: (ctx: CanvasRenderingContext2D) => void): void {
    const q = this.at(p);
    const { ctx } = this;
    ctx.save();
    ctx.translate(q.x, q.y);
    ctx.rotate((deg * Math.PI) / 180);
    ctx.scale(this.s, this.s);
    draw(ctx);
    ctx.restore();
  }

  /** 沿著某一邊內側的色條；half 是一半的長度，null 表示整條邊。 */
  edgeBar(edge: Edge, color: string, thickness: number, half: number | null = null): void {
    const t = thickness * this.s;
    const { ctx, w, h } = this;
    const horizontal = edge % 2 === 0;
    const full = horizontal ? w : h;
    const length = half === null ? full : (half * 2 * full) / (horizontal ? W : H);
    const start = (full - length) / 2;
    ctx.fillStyle = color;
    if (horizontal) ctx.fillRect(start, edge === 0 ? 0 : h - t, length, t);
    else ctx.fillRect(edge === 3 ? 0 : w - t, start, t, length);
  }

  /** 邊緣往內 inset 的位置。 */
  inside(edge: Edge, inset: number): Vec {
    const p = edgePoint(edge);
    return {
      x: p.x + Math.sign(W / 2 - p.x) * inset,
      y: p.y + Math.sign(H / 2 - p.y) * inset,
    };
  }
}

/** 固定種子的散點，用來擺樹和草。 */
export function scatter(seed: number, count: number): (Vec & { v: number })[] {
  let n = seed * 7919 + 17;
  const next = () => {
    n = (n * 16807) % 2147483647;
    return n / 2147483647;
  };
  return Array.from({ length: count }, () => ({ x: next() * W, y: next() * H, v: next() }));
}

export function pathArrow(ctx: CanvasRenderingContext2D, size: number, color: string): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = size * 0.36;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(-size, size * 0.5);
  ctx.lineTo(0, -size * 0.5);
  ctx.lineTo(size, size * 0.5);
  ctx.stroke();
}
