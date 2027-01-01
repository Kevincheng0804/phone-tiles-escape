import { wrap180, wrapQuarter } from "./angle.ts";

/** 手機機身的四邊，順時針編號：0 上、1 右、2 下、3 左。 */
export type Edge = 0 | 1 | 2 | 3;
export const EDGE_NAMES = ["上", "右", "下", "左"] as const;

export interface Point {
  x: number;
  y: number;
  /** 毫秒。 */
  t: number;
}

export interface Crossing {
  edge: Edge;
  /** 滑動方向：0 是朝機身頂端，順時針為正。 */
  direction: number;
  /** 每秒像素。 */
  speed: number;
  /** 沿滑動方向到邊緣還有多遠（像素）。 */
  distance: number;
  /** 手指離開或進入螢幕的時間。 */
  t: number;
  /** 這次觸控開始的時間。 */
  startedAt: number;
}

export const SWIPE = {
  minTravel: 24,
  /** 滑入時先收集這麼長的軌跡再判斷方向。 */
  entryTravel: 40,
  minSpeed: 80,
  /** 離邊緣這麼近，或以目前速度這麼快就會到邊緣，才算跨出螢幕。 */
  maxDistance: 60,
  maxEdgeMs: 80,
  /** 兩機之間的時間差。手指可能同時碰到兩支螢幕，校時也有誤差，所以容許負值。 */
  minGapMs: -120,
  maxGapMs: 600,
  /** 兩機量到的方向和接邊推得的方向最多差多少。 */
  maxResidual: 60,
};

interface Size {
  width: number;
  height: number;
}

/** 從 p 往 (dx, dy) 方向，先碰到哪一邊、多遠。 */
function castToEdge(p: Point, dx: number, dy: number, size: Size): { edge: Edge; distance: number } {
  const len = Math.hypot(dx, dy);
  const ux = dx / len;
  const uy = dy / len;
  const hits: { edge: Edge; distance: number }[] = [];
  if (uy < 0) hits.push({ edge: 0, distance: p.y / -uy });
  if (ux > 0) hits.push({ edge: 1, distance: (size.width - p.x) / ux });
  if (uy > 0) hits.push({ edge: 2, distance: (size.height - p.y) / uy });
  if (ux < 0) hits.push({ edge: 3, distance: p.x / -ux });
  hits.sort((a, b) => a.distance - b.distance);
  return { edge: hits[0].edge, distance: Math.max(0, hits[0].distance) };
}

function crossing(
  from: Point,
  to: Point,
  at: Point,
  outward: boolean,
  size: Size,
  screenAngle: number,
  startedAt: number,
): Crossing | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const travel = Math.hypot(dx, dy);
  const ms = to.t - from.t;
  if (travel < SWIPE.minTravel || ms <= 0) return null;
  const speed = (travel / ms) * 1000;
  if (speed < SWIPE.minSpeed) return null;
  const { edge, distance } = outward ? castToEdge(at, dx, dy, size) : castToEdge(at, -dx, -dy, size);
  if (distance > SWIPE.maxDistance && (distance / speed) * 1000 > SWIPE.maxEdgeMs) return null;
  // 畫面座標轉成機身座標，這樣畫面自動旋轉時結果仍然正確。
  return {
    edge: wrapQuarter(edge + Math.round(screenAngle / 90)) as Edge,
    direction: wrap180((Math.atan2(dx, -dy) * 180) / Math.PI + screenAngle),
    speed,
    distance,
    t: at.t,
    startedAt,
  };
}

/** 手指離開螢幕時，判斷是不是從某一邊滑出去。 */
export function detectExit(points: Point[], size: Size, screenAngle: number): Crossing | null {
  const end = points[points.length - 1];
  // 取最後約 100 毫秒的方向；移動太少就往前多看一點。
  let i = points.length - 1;
  while (
    i > 0 &&
    (end.t - points[i].t < 100 || Math.hypot(end.x - points[i].x, end.y - points[i].y) < SWIPE.minTravel)
  ) {
    i--;
  }
  return crossing(points[i], end, end, true, size, screenAngle, points[0].t);
}

/** 手指碰到螢幕並移動一小段後，判斷是不是從某一邊滑進來。 */
export function detectEntry(points: Point[], size: Size, screenAngle: number): Crossing | null {
  return crossing(points[0], points[points.length - 1], points[0], false, size, screenAngle, points[0].t);
}

export interface Match {
  exitEdge: Edge;
  entryEdge: Edge;
  /** 進入的手機相對於離開的手機，順時針轉了幾個 90 度。 */
  relativeQuarter: number;
  gapMs: number;
  /** 兩機量到的方向差，減掉接邊推得的角度。越接近 0 越可信。 */
  residual: number;
}

/** 把一次滑出和一次滑入配成一對。配不起來就回傳 null。 */
export function matchCrossing(exit: Crossing, entry: Crossing): Match | null {
  const gapMs = entry.t - exit.t;
  if (gapMs < SWIPE.minGapMs || gapMs > SWIPE.maxGapMs) return null;
  const relativeQuarter = wrapQuarter(exit.edge + 2 - entry.edge);
  const residual = wrap180(exit.direction - entry.direction - relativeQuarter * 90);
  if (Math.abs(residual) > SWIPE.maxResidual) return null;
  return { exitEdge: exit.edge, entryEdge: entry.edge, relativeQuarter, gapMs, residual };
}
