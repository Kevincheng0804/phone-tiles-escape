import { detectEntry, detectExit, SWIPE, type Crossing, type Point } from "../shared/swipe.ts";
import { screenAngle } from "./device.ts";

interface Handlers {
  /** 只在測試進行中攔截觸控，其他畫面要能正常捲動。 */
  isActive(): boolean;
  onEntry(crossing: Crossing): void;
  onExit(crossing: Crossing): void;
  /** 系統接管了觸控，例如返回手勢。 */
  onCancel?(): void;
  /** 點一下，沒有滑動。 */
  onTap?(at: Point): void;
  /** 回傳 true 表示這次觸控用來拖曳，不當成拼接的滑動。 */
  claim?(at: Point): boolean;
  /** 拖曳中和放開時的位置。 */
  onDrag?(at: Point, released: boolean): void;
}

interface Track {
  points: Point[];
  entryChecked: boolean;
  claimed: boolean;
  onControl: boolean;
}

/** 觀察整個頁面的觸控，找出滑出和滑入螢幕的動作。 */
export function watchSwipes({ isActive, onEntry, onExit, onCancel, onTap, claim, onDrag }: Handlers): void {
  const touches = new Map<number, Track>();
  const size = () => ({ width: window.innerWidth, height: window.innerHeight });
  const onControl = (e: TouchEvent) => (e.target as Element | null)?.closest?.("button, a, input, pre");

  const point = (touch: Touch, e: TouchEvent): Point => {
    const now = performance.now();
    // 少數瀏覽器的 timeStamp 基準不同，差太多就改用現在時間。
    const t = Math.abs(now - e.timeStamp) < 1000 ? e.timeStamp : now;
    return { x: touch.clientX, y: touch.clientY, t };
  };

  const checkEntry = (track: Track, minTravel: number) => {
    if (track.entryChecked) return;
    const a = track.points[0];
    const b = track.points[track.points.length - 1];
    if (Math.hypot(b.x - a.x, b.y - a.y) < minTravel) return;
    track.entryChecked = true;
    const entry = detectEntry(track.points, size(), screenAngle());
    if (entry) onEntry(entry);
  };

  const options = { passive: false };
  document.addEventListener(
    "touchstart",
    (e) => {
      if (!isActive()) return;
      // 擋掉捲動、縮放，以及部分瀏覽器的邊緣返回手勢。
      // 從按鈕上起滑也要算滑動，但不能擋掉按鈕本身的點按。
      if (e.cancelable && !onControl(e)) e.preventDefault();
      for (const touch of e.changedTouches) {
        const at = point(touch, e);
        const control = !!onControl(e);
        const claimed = !control && !!claim?.(at);
        touches.set(touch.identifier, { points: [at], entryChecked: claimed, claimed, onControl: control });
      }
    },
    options,
  );
  document.addEventListener(
    "touchmove",
    (e) => {
      for (const touch of e.changedTouches) {
        const track = touches.get(touch.identifier);
        if (!track) continue;
        if (e.cancelable) e.preventDefault();
        track.points.push(point(touch, e));
        if (track.claimed) onDrag?.(track.points[track.points.length - 1], false);
        else checkEntry(track, SWIPE.entryTravel);
      }
    },
    options,
  );
  document.addEventListener("touchend", (e) => {
    for (const touch of e.changedTouches) {
      const track = touches.get(touch.identifier);
      if (!track) continue;
      touches.delete(touch.identifier);
      const at = point(touch, e);
      track.points.push(at);
      const first = track.points[0];
      const still = track.points.every((p) => Math.hypot(p.x - first.x, p.y - first.y) < 10);
      if (still && at.t - first.t < 400) {
        if (!track.onControl) onTap?.(at);
        if (track.claimed) onDrag?.(first, true);
        continue;
      }
      if (track.claimed) {
        onDrag?.(at, true);
        continue;
      }
      checkEntry(track, SWIPE.minTravel);
      const exit = detectExit(track.points, size(), screenAngle());
      if (exit) onExit(exit);
    }
  });
  document.addEventListener("touchcancel", (e) => {
    for (const touch of e.changedTouches) {
      const track = touches.get(touch.identifier);
      if (!track) continue;
      touches.delete(touch.identifier);
      const a = track.points[0];
      const b = track.points[track.points.length - 1];
      if (Math.hypot(b.x - a.x, b.y - a.y) >= SWIPE.minTravel) onCancel?.();
      if (track.claimed) onDrag?.(a, true);
    }
  });
}
