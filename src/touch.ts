import { detectEntry, detectExit, SWIPE, type Crossing, type Point } from "../shared/swipe.ts";
import { screenAngle } from "./device.ts";

interface Handlers {
  /** 只在測試進行中攔截觸控，其他畫面要能正常捲動。 */
  isActive(): boolean;
  onEntry(crossing: Crossing): void;
  onExit(crossing: Crossing): void;
  /** 系統接管了觸控，例如返回手勢。 */
  onCancel(): void;
}

/** 觀察整個頁面的觸控，找出滑出和滑入螢幕的動作。 */
export function watchSwipes({ isActive, onEntry, onExit, onCancel }: Handlers): void {
  const touches = new Map<number, { points: Point[]; entryChecked: boolean }>();
  const size = () => ({ width: window.innerWidth, height: window.innerHeight });
  const onControl = (e: TouchEvent) => (e.target as Element | null)?.closest?.("button, a, input, pre");

  const point = (touch: Touch, e: TouchEvent): Point => {
    const now = performance.now();
    // 少數瀏覽器的 timeStamp 基準不同，差太多就改用現在時間。
    const t = Math.abs(now - e.timeStamp) < 1000 ? e.timeStamp : now;
    return { x: touch.clientX, y: touch.clientY, t };
  };

  const checkEntry = (track: { points: Point[]; entryChecked: boolean }, minTravel: number) => {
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
        touches.set(touch.identifier, { points: [point(touch, e)], entryChecked: false });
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
        checkEntry(track, SWIPE.entryTravel);
      }
    },
    options,
  );
  document.addEventListener("touchend", (e) => {
    for (const touch of e.changedTouches) {
      const track = touches.get(touch.identifier);
      if (!track) continue;
      touches.delete(touch.identifier);
      track.points.push(point(touch, e));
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
      if (Math.hypot(b.x - a.x, b.y - a.y) >= SWIPE.minTravel) onCancel();
    }
  });
}
