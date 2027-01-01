import { wrap180, wrapQuarter } from "../shared/angle.ts";
import { H, W, type Action, type Vec } from "../shared/games/common.ts";
import { freeSlot, type GameState } from "../shared/games/index.ts";
import { otherSlot, type Slot } from "../shared/session.ts";
import type { Edge } from "../shared/swipe.ts";
import { drawTile } from "./draw/index.ts";
import { TileView } from "./draw/tile.ts";

interface Pose extends Vec {
  /** 順時針角度。 */
  deg: number;
}

const DIR: Vec[] = [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }];
const GAP = 5;
const half = (edge: number): number => (edge % 2 === 0 ? H / 2 : W / 2);

/** 單機試玩：把兩支手機當成桌面上的兩塊地圖，用拖曳和點按代替搬動和轉動。 */
export class SoloTable {
  private target: Record<Slot, Pose>;
  private shown: Record<Slot, Pose>;
  private camera: { x: number; y: number; k: number } | null = null;
  private drag: { id: number; start: Vec; offset: Vec; moved: boolean } | null = null;
  private aimId: number | null = null;
  private aim: Vec | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly getState: () => GameState,
    private readonly act: (action: Action) => void,
  ) {
    const game = getState().game;
    // 坦克對戰以自己的 A 為準，另外兩款的 B 先放在下方等著。
    this.target = { A: { x: 0, y: 0, deg: 0 }, B: { x: 0, y: game === "tank" ? -H - GAP : H + 26, deg: 0 } };
    this.shown = structuredClone(this.target);
  }

  attach(): () => void {
    const { canvas } = this;
    const abort = new AbortController();
    const on = (type: "pointerdown" | "pointermove" | "pointerup" | "pointercancel", f: (e: PointerEvent) => void) =>
      canvas.addEventListener(type, f, { signal: abort.signal });
    on("pointerdown", (e) => {
      canvas.setPointerCapture(e.pointerId);
      this.down(e.pointerId, { x: e.offsetX, y: e.offsetY });
    });
    on("pointermove", (e) => this.move(e.pointerId, { x: e.offsetX, y: e.offsetY }));
    on("pointerup", (e) => this.up(e.pointerId, { x: e.offsetX, y: e.offsetY }));
    on("pointercancel", () => {
      this.drag = null;
      this.aimId = this.aim = null;
    });
    return () => abort.abort();
  }

  /** 轉動自己的手機（坦克對戰的按鈕）。 */
  turnMine(): void {
    this.act({ type: "turn", slot: "A", quarters: 1 });
  }

  draw(ctx: CanvasRenderingContext2D, width: number, height: number, time: number, dt: number): void {
    const s = this.getState();
    this.layout(s);
    const ease = 1 - Math.exp(-dt * 14);
    for (const slot of ["A", "B"] as const) {
      const [a, b] = [this.shown[slot], this.target[slot]];
      a.x += (b.x - a.x) * ease;
      a.y += (b.y - a.y) * ease;
      a.deg += wrap180(b.deg - a.deg) * ease;
    }
    this.follow(width, height, dt);

    ctx.fillStyle = "#2a211b";
    ctx.fillRect(0, 0, width, height);
    const free = freeSlot(s);
    const order: Slot[] = free ? [otherSlot(free), free] : ["B", "A"];
    for (const slot of order) {
      const p = this.toScreen(this.shown[slot]);
      const k = this.camera!.k;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate((this.shown[slot].deg * Math.PI) / 180);
      if (this.drag?.moved && slot === free) ctx.scale(1.05, 1.05);
      const [w, h] = [W * k, H * k];
      ctx.fillStyle = "#0b0f0e";
      ctx.shadowColor = "rgba(0,0,0,.5)";
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.roundRect(-w / 2 - 3, -h / 2 - 3, w + 6, h + 6, 12);
      ctx.fill();
      ctx.shadowColor = "transparent";
      ctx.beginPath();
      ctx.roundRect(-w / 2, -h / 2, w, h, 9);
      ctx.clip();
      ctx.translate(-w / 2, -h / 2);
      drawTile(new TileView(ctx, w, h, time, -this.shown[slot].deg), s, slot, slot === "A" ? this.aim : null);
      ctx.restore();
    }
  }

  /** 依照相接的邊，算出空著的手機該放在哪裡。 */
  private layout(s: GameState): void {
    if (!s.link) return;
    // 坦克對戰：自己在下、對手在上，缺口永遠在兩者之間。
    if (s.game === "tank") {
      const quarterA = wrapQuarter(0 - s.link.A);
      const quarterB = wrapQuarter(2 - s.link.B);
      this.target.A = { x: 0, y: 0, deg: quarterA * 90 };
      this.target.B = { x: 0, y: -(half(s.link.A) + half(s.link.B) + GAP), deg: quarterB * 90 };
      return;
    }
    if (this.drag?.moved) return;
    const free = freeSlot(s)!;
    const anchor = this.target[otherSlot(free)];
    const d = wrapQuarter(s.link[otherSlot(free)] + Math.round(anchor.deg / 90));
    const distance = half(s.link[otherSlot(free)]) + half(s.link[free]) + GAP;
    this.target[free] = {
      x: anchor.x + DIR[d].x * distance,
      y: anchor.y + DIR[d].y * distance,
      deg: wrapQuarter(d + 2 - s.link[free]) * 90,
    };
  }

  /** 鏡頭框住兩塊地圖；拖曳時不動，才不會跟手指打架。 */
  private follow(width: number, height: number, dt: number): void {
    if (this.drag?.moved && this.camera) return;
    const boxes = (["A", "B"] as const).map((slot) => {
      const p = this.target[slot];
      const sideways = Math.round(p.deg / 90) % 2 !== 0;
      return { ...p, hw: (sideways ? H : W) / 2, hh: (sideways ? W : H) / 2 };
    });
    const x0 = Math.min(...boxes.map((b) => b.x - b.hw));
    const x1 = Math.max(...boxes.map((b) => b.x + b.hw));
    const y0 = Math.min(...boxes.map((b) => b.y - b.hh));
    const y1 = Math.max(...boxes.map((b) => b.y + b.hh));
    // 上方留給資訊列，下方留給提示和按鈕。
    const [top, bottom] = [96, 128];
    const k = Math.min((width - 28) / (x1 - x0), (height - top - bottom) / (y1 - y0), 2.6);
    const next = { k, x: (x0 + x1) / 2, y: (y0 + y1) / 2 + (bottom - top) / 2 / k };
    if (!this.camera) {
      this.camera = next;
      return;
    }
    const ease = 1 - Math.exp(-dt * 6);
    this.camera.x += (next.x - this.camera.x) * ease;
    this.camera.y += (next.y - this.camera.y) * ease;
    this.camera.k += (next.k - this.camera.k) * ease;
  }

  private toScreen(p: Vec): Vec {
    const c = this.camera!;
    return {
      x: this.canvas.clientWidth / 2 + (p.x - c.x) * c.k,
      y: this.canvas.clientHeight / 2 + (p.y - c.y) * c.k,
    };
  }

  private toWorld(p: Vec): Vec {
    const c = this.camera!;
    return {
      x: (p.x - this.canvas.clientWidth / 2) / c.k + c.x,
      y: (p.y - this.canvas.clientHeight / 2) / c.k + c.y,
    };
  }

  /** 桌面座標換成某塊地圖上的座標（0 到 100、0 到 180）。 */
  private toTile(slot: Slot, world: Vec): Vec {
    const p = this.target[slot];
    const a = (-p.deg * Math.PI) / 180;
    const [dx, dy] = [world.x - p.x, world.y - p.y];
    return {
      x: dx * Math.cos(a) - dy * Math.sin(a) + W / 2,
      y: dx * Math.sin(a) + dy * Math.cos(a) + H / 2,
    };
  }

  private down(id: number, at: Vec): void {
    if (!this.camera || this.drag || this.aimId !== null) return;
    const s = this.getState();
    if (s.phase !== "playing") return;
    const world = this.toWorld(at);
    const free = freeSlot(s);
    const slot = free ?? "A";
    const local = this.toTile(slot, world);
    const margin = free ? 12 : 0;
    if (local.x < -margin || local.x > W + margin || local.y < -margin || local.y > H + margin) return;
    if (s.game === "tank") {
      const tank = s.tanks.A;
      if (Math.hypot(local.x - tank.x, local.y - tank.y) < 22) this.aimId = id;
      else this.act({ type: "move", slot: "A", x: local.x, y: local.y });
      return;
    }
    const p = this.target[slot];
    this.drag = { id, start: at, offset: { x: p.x - world.x, y: p.y - world.y }, moved: false };
  }

  private move(id: number, at: Vec): void {
    if (this.aimId === id) {
      this.aim = this.toTile("A", this.toWorld(at));
      return;
    }
    const { drag } = this;
    if (drag?.id !== id) return;
    if (Math.hypot(at.x - drag.start.x, at.y - drag.start.y) > 10) drag.moved = true;
    if (!drag.moved) return;
    const free = freeSlot(this.getState());
    if (!free) return;
    const world = this.toWorld(at);
    const pose = this.target[free];
    pose.x = this.shown[free].x = world.x + drag.offset.x;
    pose.y = this.shown[free].y = world.y + drag.offset.y;
  }

  private up(id: number, at: Vec): void {
    const s = this.getState();
    if (this.aimId === id) {
      if (this.aim && s.game === "tank") {
        const { x, y } = s.tanks.A;
        const [dx, dy] = [this.aim.x - x, this.aim.y - y];
        if (Math.hypot(dx, dy) > 8) this.act({ type: "fire", slot: "A", dx, dy });
      }
      this.aimId = this.aim = null;
      return;
    }
    const { drag } = this;
    if (drag?.id !== id) return;
    this.move(id, at);
    this.drag = null;
    const free = freeSlot(s);
    if (!free) return;
    if (!drag.moved) {
      if (s.link) this.act({ type: "turn", slot: free, quarters: 1 });
      else this.target[free].deg += 90;
      return;
    }
    this.drop(free);
  }

  /** 放開後，吸附到角色那塊地圖最近的一邊。 */
  private drop(free: Slot): void {
    const holder = otherSlot(free);
    const local = this.toTile(holder, this.target[free]);
    const nx = (local.x - W / 2) / (W / 2);
    const ny = (local.y - H / 2) / (H / 2);
    const edge = (Math.abs(nx) > Math.abs(ny) ? (nx > 0 ? 1 : 3) : ny > 0 ? 2 : 0) as Edge;
    const d = edge + Math.round(this.target[holder].deg / 90);
    const mine = wrapQuarter(d + 2 - Math.round(this.target[free].deg / 90)) as Edge;
    this.act({ type: "link", A: 0, B: 0, [holder]: edge, [free]: mine });
  }
}
