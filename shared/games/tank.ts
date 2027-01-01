import { otherSlot, type Slot } from "../session.ts";
import type { Edge } from "../swipe.ts";
import { baseState, edgePoint, H, rand, relativeQuarter, say, W, type BaseState, type Options, type Vec } from "./common.ts";

/** 坦克對戰：砲彈只能從兩機相接的缺口飛過去，轉動手機就能改變缺口的位置。 */
export interface Tank extends Vec {
  goal: Vec | null;
  /** 砲管方向，0 是朝機身頂端，順時針為正。 */
  facing: number;
  hp: number;
  reload: number;
  safe: number;
}

export interface Shell extends Vec {
  slot: Slot;
  vx: number;
  vy: number;
  owner: Slot;
  life: number;
}

export interface TankState extends BaseState {
  game: "tank";
  solo: boolean;
  tanks: Record<Slot, Tank>;
  shells: Shell[];
  winner: Slot | null;
  /** 電腦對手下次移動、射擊、轉向的倒數（秒）。 */
  bot: { move: number; fire: number; turn: number };
}

export const TANK = {
  hp: 3,
  radius: 8,
  speed: 34,
  shellSpeed: 95,
  shellLife: 3.5,
  reload: 1.1,
  safe: 1.2,
  /** 相接的邊上，中央這麼寬的缺口可以讓砲彈通過。 */
  gapHalf: 26,
};

/** 兩塊地圖的掩體位置相同。 */
export const ROCKS: (Vec & { r: number })[] = [
  { x: 24, y: 52, r: 9 },
  { x: 76, y: 128, r: 9 },
  { x: 74, y: 40, r: 6 },
  { x: 26, y: 140, r: 6 },
];

const newTank = (): Tank => ({ x: 50, y: 90, goal: null, facing: 0, hp: TANK.hp, reload: 0, safe: 0 });

export function createTank(now: number, seed: number, { solo }: Options): TankState {
  const s: TankState = {
    ...baseState(now, seed),
    game: "tank",
    solo,
    tanks: { A: newTank(), B: newTank() },
    shells: [],
    winner: null,
    bot: { move: 1, fire: 2.5, turn: 9 },
  };
  if (solo) {
    s.link = { A: 0, B: 2, id: 1 };
    s.links = 1;
  }
  return s;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function moveTank(s: TankState, slot: Slot, x: number, y: number): void {
  const r = TANK.radius;
  s.tanks[slot].goal = { x: clamp(x, r, W - r), y: clamp(y, r, H - r) };
}

export function fire(s: TankState, slot: Slot, dx: number, dy: number): void {
  const tank = s.tanks[slot];
  const len = Math.hypot(dx, dy);
  if (tank.reload > 0 || len < 1e-3) return;
  const ux = dx / len;
  const uy = dy / len;
  tank.facing = (Math.atan2(ux, -uy) * 180) / Math.PI;
  tank.reload = TANK.reload;
  s.shells.push({
    slot,
    owner: slot,
    x: tank.x + ux * TANK.radius,
    y: tank.y + uy * TANK.radius,
    vx: ux * TANK.shellSpeed,
    vy: uy * TANK.shellSpeed,
    life: TANK.shellLife,
  });
}

/** 把砲彈從一支手機的邊緣，換算到另一支手機的座標。 */
export function passThrough(s: TankState, shell: Shell, edge: Edge): boolean {
  if (!s.link || s.link[shell.slot] !== edge) return false;
  const middle = edgePoint(edge);
  const along = edgePoint(edge, 1);
  const u = (shell.x - middle.x) * (along.x - middle.x) + (shell.y - middle.y) * (along.y - middle.y);
  if (Math.abs(u) > TANK.gapHalf) return false;

  const to = otherSlot(shell.slot);
  // 兩邊面對面，所以沿邊的方向相反。
  const p = edgePoint(s.link[to], -u);
  const r = relativeQuarter(s.link);
  // 從 A 到 B 要反轉相對角度，從 B 到 A 則相反。
  let turns = shell.slot === "A" ? (4 - r) % 4 : r;
  while (turns-- > 0) [shell.vx, shell.vy] = [-shell.vy, shell.vx];
  shell.slot = to;
  shell.x = p.x;
  shell.y = p.y;
  return true;
}

export function stepTank(s: TankState, dt: number): void {
  for (const tank of Object.values(s.tanks)) stepDriving(tank, dt);
  if (s.solo) stepBot(s, dt);

  s.shells = s.shells.filter((shell) => {
    shell.life -= dt;
    shell.x += shell.vx * dt;
    shell.y += shell.vy * dt;
    const edge: Edge | null = shell.y < 0 ? 0 : shell.x > W ? 1 : shell.y > H ? 2 : shell.x < 0 ? 3 : null;
    if (edge !== null && !passThrough(s, shell, edge)) {
      if (edge % 2 === 0) shell.vy = -shell.vy;
      else shell.vx = -shell.vx;
      shell.x = clamp(shell.x, 0, W);
      shell.y = clamp(shell.y, 0, H);
    }
    if (ROCKS.some((r) => Math.hypot(r.x - shell.x, r.y - shell.y) < r.r)) return false;

    const target = s.tanks[shell.slot];
    if (shell.owner !== shell.slot && Math.hypot(target.x - shell.x, target.y - shell.y) < TANK.radius + 1.5) {
      if (target.safe <= 0) {
        target.hp--;
        target.safe = TANK.safe;
        say(s, `${shell.slot} 被打中了`);
        if (target.hp <= 0) {
          s.winner = shell.owner;
          s.phase = s.solo && shell.owner === "B" ? "lost" : "won";
        }
      }
      return false;
    }
    return shell.life > 0;
  });
}

function stepDriving(tank: Tank, dt: number): void {
  tank.reload = Math.max(0, tank.reload - dt);
  tank.safe = Math.max(0, tank.safe - dt);
  if (!tank.goal) return;
  const dx = tank.goal.x - tank.x;
  const dy = tank.goal.y - tank.y;
  const distance = Math.hypot(dx, dy);
  const step = TANK.speed * dt;
  if (distance <= step) {
    tank.x = tank.goal.x;
    tank.y = tank.goal.y;
    tank.goal = null;
  } else {
    tank.x += (dx / distance) * step;
    tank.y += (dy / distance) * step;
  }
  for (const rock of ROCKS) {
    const ox = tank.x - rock.x;
    const oy = tank.y - rock.y;
    const d = Math.hypot(ox, oy) || 1e-3;
    const min = rock.r + TANK.radius;
    if (d < min) {
      // 推出掩體外，順勢繞過去。
      tank.x = rock.x + (ox / d) * min;
      tank.y = rock.y + (oy / d) * min;
      if (distance < min) tank.goal = null;
    }
  }
}

function stepBot(s: TankState, dt: number): void {
  const { bot } = s;
  const me = s.tanks.B;
  bot.move -= dt;
  bot.fire -= dt;
  bot.turn -= dt;
  if (bot.move <= 0) {
    bot.move = 1.2 + rand(s) * 1.6;
    moveTank(s, "B", 15 + rand(s) * 70, 20 + rand(s) * 140);
  }
  if (bot.fire <= 0 && s.link) {
    bot.fire = 1.9 + rand(s) * 1.4;
    const aim = edgePoint(s.link.B, (rand(s) - 0.5) * 44);
    fire(s, "B", aim.x - me.x, aim.y - me.y);
  }
  if (bot.turn <= 0 && s.link) {
    bot.turn = 7 + rand(s) * 5;
    s.link = { ...s.link, B: ((s.link.B + (rand(s) < 0.5 ? 1 : 3)) % 4) as Edge };
    say(s, "對手轉動手機了");
  }
}
