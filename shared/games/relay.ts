import { otherSlot, type Slot } from "../session.ts";
import type { Edge } from "../swipe.ts";
import { baseState, curve, edgePoint, H, pick, rand, say, W, type BaseState, type Options, type Vec } from "./common.ts";

/** 接力逃脫：角色自動往前走，走到另一支手機後，原本的手機就空出來鋪下一段路。 */
export interface RelayTile {
  ports: [Edge, Edge];
  /** 單行道只能從這一邊進入；null 表示兩邊都可以。 */
  only: Edge | null;
}

export interface RelayState extends BaseState {
  game: "relay";
  tiles: Record<Slot, RelayTile>;
  /** 角色所在的手機，不能移動。 */
  holder: Slot;
  entry: Edge;
  exit: Edge;
  /** 角色在這塊地圖走了多少，0 到 1。 */
  progress: number;
  crossed: number;
  goal: number;
  /** 怪物落後幾塊地圖，歸零就被抓到。 */
  gap: number;
  /** 走完一塊地圖要幾秒。 */
  tileSeconds: number;
}

export const RELAY = {
  goal: 12,
  startGap: 1.6,
  maxGap: 2,
  monsterSpeed: 0.85,
  /** 路提早接好時，角色會用跑的。 */
  runBoost: 2,
  /** 每過一塊地圖，走完一塊所需的時間乘上這個數。 */
  speedUp: 0.95,
  oneWayFrom: 4,
  oneWayChance: 0.45,
};

export function createRelay(now: number, seed: number, { solo }: Options): RelayState {
  const s: RelayState = {
    ...baseState(now, seed),
    game: "relay",
    tiles: { A: { ports: [2, 0], only: null }, B: { ports: [2, 1], only: null } },
    holder: "A",
    entry: 2,
    exit: 0,
    progress: 0,
    crossed: 0,
    goal: RELAY.goal,
    gap: RELAY.startGap,
    tileSeconds: solo ? 7 : 12,
  };
  s.tiles.B = deal(s);
  return s;
}

function deal(s: RelayState): RelayTile {
  const a = pick(s, [0, 1, 2, 3] as const);
  const b = ((a + pick(s, [1, 2, 3] as const)) % 4) as Edge;
  const oneWay = s.crossed >= RELAY.oneWayFrom && rand(s) < RELAY.oneWayChance;
  return { ports: [a, b], only: oneWay ? a : null };
}

/** 這一邊能不能讓角色走進來。 */
export const canEnter = (tile: RelayTile, edge: Edge): boolean =>
  tile.ports.includes(edge) && (tile.only === null || tile.only === edge);

/** 前方的路是否已經接好。 */
export function relayReady(s: RelayState): boolean {
  const free = otherSlot(s.holder);
  return !!s.link && s.link[s.holder] === s.exit && canEnter(s.tiles[free], s.link[free]);
}

export function stepRelay(s: RelayState, dt: number): void {
  const pace = 1 / s.tileSeconds;
  const ready = relayReady(s);
  const before = s.progress;
  s.progress = Math.min(1, s.progress + pace * (ready ? RELAY.runBoost : 1) * dt);
  s.gap = Math.min(RELAY.maxGap, s.gap + (s.progress - before) - pace * RELAY.monsterSpeed * dt);
  if (s.gap <= 0) {
    s.gap = 0;
    s.phase = "lost";
    return;
  }
  if (s.progress < 1 || !ready) return;

  const left = s.holder;
  const next = otherSlot(left);
  const tile = s.tiles[next];
  s.crossed++;
  s.holder = next;
  s.entry = s.link![next];
  s.exit = tile.ports[0] === s.entry ? tile.ports[1] : tile.ports[0];
  s.progress = 0;
  s.tileSeconds *= RELAY.speedUp;
  if (s.crossed >= s.goal) s.phase = "won";
  else s.tiles[left] = deal(s);
}

export function relayLinked(s: RelayState): void {
  if (relayReady(s)) return say(s, "接上了，快跑！");
  const free = otherSlot(s.holder);
  const link = s.link!;
  if (link[s.holder] !== s.exit) say(s, "要接在角色前進的那一邊");
  else if (!s.tiles[free].ports.includes(link[free])) say(s, "這一邊沒有路，轉一下");
  else say(s, "單行道方向反了");
}

const center: Vec = { x: W / 2, y: H / 2 };
export const roadPoint = (a: Edge, b: Edge, p: number): Vec => curve(edgePoint(a), center, edgePoint(b), p);
