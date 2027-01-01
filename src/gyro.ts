import { RotationTracker, type Sample, type TrackerState } from "../shared/rotation-tracker.ts";
import { wrap180, wrapQuarter } from "../shared/angle.ts";
import { $, copyText, displayMode, keepAwake, screenAngle, watchRotationLock } from "./device.ts";
import "./style.css";

const TURNS = 20;
const PASS = 19;
/** 轉到新方向並維持這麼久才判定，免得中途停頓就算數。 */
const HOLD_MS = 500;

interface Turn {
  ok: boolean;
  note: string;
}

type Phase = "intro" | "calibrating" | "ready" | "waiting" | "turning" | "returning" | "done";

const tracker = new RotationTracker();
let phase: Phase = "intro";
let mode: "full" | "quick" = "full";
let sample: Sample | null = null;
let state: TrackerState | null = null;
let settledSince: number | null = null;
let samples = 0;
let firstSampleAt = 0;
let startedAt = 0;
let turns: Turn[] = [];
let falseTriggers = 0;
let direction: 1 | -1 = 1;
let base = 0;
let nextTurnAt = 0;
let changedSince: number | null = null;
let report = "";

function setPhase(next: Phase): void {
  phase = next;
  document.body.dataset.phase = next;
  settledSince = null;
  changedSince = null;
}

async function begin(): Promise<void> {
  keepAwake();
  const api = window.DeviceOrientationEvent as unknown as
    | { requestPermission?: () => Promise<string> }
    | undefined;
  if (!api) return fail("這個瀏覽器不支援陀螺儀。");
  if (api.requestPermission) {
    try {
      if ((await api.requestPermission()) !== "granted") {
        return fail("沒有取得動作感測授權。請完全關閉這個分頁，重新開啟後再按一次，並選「允許」。");
      }
    } catch {
      return fail("無法要求動作感測授權。請確認網址是 https 開頭，並改用 Safari 或 Chrome 開啟。");
    }
  }
  $("error").hidden = true;
  window.addEventListener("deviceorientation", onOrientation);
  setPhase("calibrating");
  setTimeout(() => {
    if (!sample) fail("收不到陀螺儀資料。請用手機開啟，並確認瀏覽器允許使用動作感測器。");
  }, 2500);
}

function fail(message: string): void {
  setPhase("intro");
  $("error").textContent = message;
  $("error").hidden = false;
}

function onOrientation(e: DeviceOrientationEvent): void {
  if (e.alpha === null || e.beta === null || e.gamma === null) return;
  const t = performance.now();
  const first = !sample;
  sample = { alpha: e.alpha, beta: e.beta, gamma: e.gamma, t };
  if (first) {
    tracker.calibrate(sample);
    firstSampleAt = t;
  }
  samples++;
  state = tracker.update(sample);
  step(t);
  render(t);
}

/** 平放靜止並維持 ms 毫秒。 */
function settledFor(ms: number, t: number): boolean {
  if (!state!.flat || !state!.still) {
    settledSince = null;
    return false;
  }
  settledSince ??= t;
  return t - settledSince >= ms;
}

function step(t: number): void {
  const s = state!;
  if (phase === "calibrating" && settledFor(1000, t)) {
    tracker.calibrate(sample!);
    setPhase("ready");
  } else if (phase === "waiting") {
    if (s.quarter !== base) {
      falseTriggers++;
      base = s.quarter;
    }
    if (t >= nextTurnAt) {
      direction = Math.random() < 0.5 ? 1 : -1;
      setPhase("turning");
    }
  } else if (phase === "turning") {
    if (s.quarter === base || !s.flat || !s.still || s.ambiguous) {
      changedSince = null;
      return;
    }
    changedSince ??= t;
    if (t - changedSince < HOLD_MS) return;
    const turned = wrap180((s.quarter - base) * 90);
    const ok = turned === direction * 90;
    finishTurn({ ok, note: ok ? "" : `要求 ${describe(direction * 90)}，偵測到 ${describe(turned)}` });
  } else if (phase === "returning" && returnRequested && settledFor(800, t)) {
    finish(t);
  }
}

const describe = (deg: number): string =>
  Math.abs(deg) === 180 ? "180°" : `${deg > 0 ? "順時針" : "逆時針"} ${Math.abs(deg)}°`;

function startRun(next: "full" | "quick"): void {
  mode = next;
  turns = [];
  falseTriggers = 0;
  tracker.calibrate(sample!);
  startedAt = performance.now();
  scheduleTurn(1500);
}

function scheduleTurn(wait?: number): void {
  base = state!.quarter;
  // 完整測試把 20 次轉動分散在約 5 分鐘內，讓漂移有時間累積。
  const ms = wait ?? (mode === "full" ? 8000 + Math.random() * 8000 : 1500);
  nextTurnAt = performance.now() + ms;
  setPhase("waiting");
}

function finishTurn(turn: Turn): void {
  turns.push(turn);
  if (turns.length < TURNS) scheduleTurn();
  else setPhase("returning");
}

let returnRequested = false;

function finish(t: number): void {
  returnRequested = false;
  const s = state!;
  const ok = turns.filter((x) => x.ok).length;
  const pass = ok >= PASS && s.quarter === 0;
  const minutes = (t - startedAt) / 60000;
  const rate = samples / ((t - firstSampleAt) / 1000);
  report = [
    `陀螺儀測試 ${new Date().toLocaleString("zh-TW")}（${mode === "full" ? "完整" : "快速"}）`,
    `正確 ${ok}/${TURNS}，${pass ? "通過" : "未通過"}`,
    `最後方向：${s.quarter === 0 ? "正確" : `錯誤，系統認為是順時針 ${s.quarter * 90}°`}`,
    `誤判（沒要求轉動卻改變方向）：${falseTriggers} 次`,
    `經過 ${minutes.toFixed(1)} 分鐘，感測器累積誤差 ${s.rawAngle.toFixed(1)}°，修正後 ${s.angle.toFixed(1)}°`,
    `取樣率 ${rate.toFixed(0)} 次/秒`,
    ...turns.flatMap((x, i) => (x.ok ? [] : [`#${i + 1} ${x.note}`])),
    "",
    `${displayMode()}，${navigator.userAgent}`,
  ].join("\n");
  $("verdict").textContent = pass ? "通過" : "未通過";
  $("verdict").dataset.ok = String(pass);
  $("score").textContent = `${ok} / ${TURNS}`;
  $("report").textContent = report;
  setPhase("done");
}

function render(t: number): void {
  const s = state!;
  // 箭頭在真實世界中應該永遠指向開場的方向。
  $("needle").style.transform = `rotate(${-s.angle - screenAngle()}deg)`;
  $("angle").textContent = `${Math.round(s.angle)}°`;
  $("chip-flat").dataset.on = String(s.flat);
  $("chip-still").dataset.on = String(s.still);
  $("quarter").textContent = `方向 ${wrapQuarter(s.quarter) * 90}°`;

  const ok = turns.filter((x) => x.ok).length;
  $("progress").textContent = `第 ${Math.min(turns.length + 1, TURNS)} / ${TURNS} 次，正確 ${ok}`;
  if (phase === "calibrating") {
    $("prompt").textContent = "平放手機，手離開";
    $("hint").textContent = s.flat ? "保持不動 1 秒" : "手機還沒放平";
  } else if (phase === "ready") {
    $("prompt").textContent = "已對準";
    $("hint").textContent = "箭頭應該永遠指向同一個方向。可以先轉轉看，再把手機放回原位開始測試。";
  } else if (phase === "waiting") {
    const last = turns.at(-1);
    $("prompt").textContent = last ? (last.ok ? "正確" : "判斷錯誤") : "準備";
    $("hint").textContent = `先不要動，${Math.max(1, Math.ceil((nextTurnAt - t) / 1000))} 秒後轉動`;
  } else if (phase === "turning") {
    $("prompt").textContent = `${direction === 1 ? "↻ 順時針" : "↺ 逆時針"}轉 90°`;
    $("hint").textContent =
      s.ambiguous && s.flat ? "角度離 90° 太遠，請擺正一點" : "貼著桌面轉，轉好後手離開";
  } else if (phase === "returning") {
    $("prompt").textContent = "轉回開場的方向";
    $("hint").textContent = returnRequested ? "手離開，保持不動" : "對齊桌上的記號後，按「已對齊」";
  }
  ($("undo") as HTMLButtonElement).disabled = turns.length === 0;
}

$("begin").addEventListener("click", () => void begin());
$("full").addEventListener("click", () => startRun("full"));
$("quick").addEventListener("click", () => startRun("quick"));
$("nothing").addEventListener("click", () =>
  finishTurn({ ok: false, note: `要求 ${describe(direction * 90)}，沒有偵測到` }),
);
$("undo").addEventListener("click", () => {
  turns.pop();
  scheduleTurn(1500);
});
$("aligned").addEventListener("click", () => {
  returnRequested = true;
  settledSince = null;
});
$("copy").addEventListener("click", (e) => void copyText(report, e.currentTarget as HTMLButtonElement));
$("again").addEventListener("click", () => setPhase("calibrating"));
watchRotationLock($("rotated"));
setPhase("intro");
