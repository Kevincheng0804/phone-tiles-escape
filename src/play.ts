import qrcode from "qrcode-generator";
import { newRoomCode, ROOM_PATTERN } from "../shared/protocol.ts";
import type { GameClientMessage, GameServerMessage } from "../shared/game-protocol.ts";
import { act, advance, createGame, GAMES, isGameId, type GameId, type GameState } from "../shared/games/index.ts";
import { H, W, type Vec } from "../shared/games/common.ts";
import { LEVELS } from "../shared/games/puzzle.ts";
import { RELAY, relayReady } from "../shared/games/relay.ts";
import { RotationTracker, type Sample } from "../shared/rotation-tracker.ts";
import { wrapQuarter } from "../shared/angle.ts";
import type { Edge } from "../shared/swipe.ts";
import { $, goFullscreen, keepAwake, screenAngle, watchRotationLock } from "./device.ts";
import { drawTile } from "./draw/index.ts";
import { TileView } from "./draw/tile.ts";
import { RoomClient } from "./room.ts";
import { SoloTable } from "./solo.ts";
import { watchSwipes } from "./touch.ts";
import "./style.css";
import "./play.css";

type Room = Extract<GameServerMessage, { type: "state" }>;

const params = new URLSearchParams(location.search);
const invited = params.get("room")?.toUpperCase() ?? "";
let game: GameId = isGameId(params.get("game")) ? (params.get("game") as GameId) : "relay";

const canvas = $<HTMLCanvasElement>("stage");
const ctx = canvas.getContext("2d")!;
let state: GameState | null = null;
let solo: SoloTable | null = null;
let detachSolo: (() => void) | null = null;
let room: RoomClient<GameClientMessage, Room> | null = null;
let duo: Room | null = null;
let connected = false;
let aim: Vec | null = null;

// ---------- 畫面 ----------

function show(screenName: "menu" | "lobby" | "playing"): void {
  document.body.dataset.phase = screenName;
}

function describeGame(): void {
  const info = GAMES[game];
  document.title = info.name;
  $("game-name").textContent = info.name;
  $("tagline").textContent = info.tagline;
}

const now = () => (room ? room.toServerTime(performance.now()) : performance.now());

let lastFrame = performance.now();
function frame(time: number): void {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (time - lastFrame) / 1000);
  lastFrame = time;
  if (!state || document.body.dataset.phase !== "playing") return;
  advance(state, now());

  const dpr = Math.min(2, devicePixelRatio || 1);
  const [w, h] = [canvas.clientWidth, canvas.clientHeight];
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (solo) solo.draw(ctx, w, h, time / 1000, dt);
  else if (duo) drawTile(new TileView(ctx, w, h, time / 1000), state, duo.you, aim);
  hud(state);
}

let shownNotice = -1;
let noticeTimer = 0;
const setText = (id: string, text: string) => {
  const el = $(id);
  if (el.textContent !== text) el.textContent = text;
};

function hud(s: GameState): void {
  if (s.notice.id !== shownNotice) {
    shownNotice = s.notice.id;
    setText("notice", s.notice.text);
    $("notice").hidden = !s.notice.text;
    clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(() => ($("notice").hidden = true), 2200);
  }

  const bar = $("danger");
  bar.hidden = s.game !== "relay";
  if (s.game === "relay") {
    setText("status", `第 ${Math.min(s.crossed + 1, s.goal)} 段，共 ${s.goal} 段`);
    bar.style.setProperty("--gap", String(s.gap / RELAY.maxGap));
    bar.dataset.close = String(s.gap < 0.6);
  } else if (s.game === "puzzle") {
    const level = LEVELS[s.level];
    setText("status", `第 ${s.level + 1} 關：${level.name}，已接 ${s.moves} 次，最少 ${level.par} 次`);
  } else {
    const hearts = (slot: "A" | "B") => "●".repeat(s.tanks[slot].hp) || "0";
    setText("status", duo ? `A ${hearts("A")}　B ${hearts("B")}` : `你 ${hearts("A")}　對手 ${hearts("B")}`);
  }
  setText("hint", hint(s));
  // 收得到陀螺儀資料就不需要手動按鈕。
  $("turn").hidden = duo ? sample !== null : s.game !== "tank";

  const over = s.phase !== "playing";
  if ($("result").hidden === over) $("result").hidden = !over;
  if (over) result(s);
}

function hint(s: GameState): string {
  if (!duo) {
    if (s.game === "tank") return "黃色是你。點地面移動，從坦克往外拖曳開砲";
    return "拖曳沒有角色的地圖，點一下轉 90 度";
  }
  if (!duo.online.A || !duo.online.B) return "另一支手機斷線了，遊戲暫停";
  if (s.game === "tank") return s.link ? "點地面移動，從坦克往外拖曳開砲" : "兩支手機貼在一起，從一支滑到另一支";
  if (s.game === "relay") {
    if (relayReady(s)) return "路接好了";
    return s.holder === duo.you ? "不要動這支手機" : "把亮邊貼到角色前面，滑一下接上";
  }
  return s.holder === duo.you ? "不要動這支手機" : "找到同色的路口，貼好後滑一下";
}

function result(s: GameState): void {
  const won = s.phase === "won";
  const last = s.game === "puzzle" && s.level + 1 === LEVELS.length;
  if (s.game === "relay") {
    setText("result-title", won ? "逃出來了！" : "被怪物追上了");
    setText("result-text", won ? `兩支手機接力走完 ${s.goal} 段路。` : `走了 ${s.crossed} 段。路越早接好，角色跑得越快。`);
  } else if (s.game === "puzzle") {
    const par = LEVELS[s.level].par;
    setText("result-title", last ? "全部過關！" : "過關！");
    setText("result-text", s.moves <= par ? `用了最少的 ${par} 次。` : `接了 ${s.moves} 次，最少可以 ${par} 次。`);
  } else {
    setText("result-title", duo ? `${s.winner} 獲勝！` : won ? "你贏了！" : "你輸了");
    setText("result-text", duo ? (s.winner === duo.you ? "就是這支手機。" : "再來一場？") : "突然轉手機，可以讓對手的砲彈打在牆上。");
  }
  const next = s.game === "puzzle" && won && !last;
  setText("again", next ? "下一關" : "再玩一次");
}

// ---------- 單機試玩 ----------

function startSolo(): void {
  state = createGame(game, performance.now(), (Math.random() * 2 ** 32) >>> 0, { solo: true });
  shownNotice = -1;
  detachSolo?.();
  solo = new SoloTable(canvas, () => state!, (action) => {
    advance(state!, now());
    act(state!, action);
  });
  detachSolo = solo.attach();
  show("playing");
}

// ---------- 兩支手機 ----------

function join(code: string, creating: boolean): void {
  // 都要在點按的當下要求；斷線重連時也會再走一次這裡。
  void enableGyro();
  void goFullscreen();
  keepAwake();
  history.replaceState(null, "", `?game=${game}&room=${code}`);
  const url = `${location.origin}/play?room=${code}`;
  const qr = qrcode(0, "M");
  qr.addData(url);
  qr.make();
  $("qr").innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  setText("code", code);
  show("lobby");

  room = new RoomClient<GameClientMessage, Room>(
    `/api/game/${code}`,
    {
      onState: receive,
      onConnection(isConnected) {
        connected = isConnected;
        $("offline").hidden = connected;
      },
      onRefused(reason) {
        room = null;
        duo = state = null;
        showError(reason === "full" ? `房間 ${code} 已經有兩支手機了。` : "這個房間已在另一個分頁開啟。");
        show("menu");
      },
    },
    creating ? { game } : {},
  );
}

function receive(next: Room): void {
  const previous = duo?.state?.link?.id ?? 0;
  duo = next;
  state = next.state;
  game = next.game;
  describeGame();
  setText("lobby-slot", next.you);
  setText("lobby-rule", GAMES[game].duo);
  const both = next.online.A && next.online.B;
  const waiting = next.ready[next.you];
  setText("lobby-status", !both ? "等另一支手機加入" : waiting ? "等另一支手機準備好" : "兩支手機都連上了");
  const ready = $<HTMLButtonElement>("ready");
  ready.disabled = !both || waiting;
  ready.textContent = waiting ? "已準備好" : "準備好了";
  if (!state) return show("lobby");
  // 剛重新接上時兩機是對齊的，正好用來校正陀螺儀。
  if (state.link && state.link.id !== previous) recalibrate();
  show("playing");
}

// 陀螺儀：只回報「轉了幾格」，由遊戲規則決定有沒有作用。
const tracker = new RotationTracker();
let sample: Sample | null = null;
let flat = false;
let calibrated = false;
let sentQuarter = 0;

let gyroRequested = false;

async function enableGyro(): Promise<void> {
  if (gyroRequested) return;
  gyroRequested = true;
  const api = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> } | undefined;
  try {
    if (api?.requestPermission && (await api.requestPermission()) !== "granted") return;
  } catch {
    return;
  }
  window.addEventListener("deviceorientation", (e) => {
    if (e.alpha === null || e.beta === null || e.gamma === null) return;
    const first = !sample;
    sample = { alpha: e.alpha, beta: e.beta, gamma: e.gamma, t: performance.now() };
    if (first) tracker.calibrate(sample);
    const s = tracker.update(sample);
    flat = s.flat;
    if (!calibrated) {
      if (s.flat && s.still) recalibrate();
      return;
    }
    if (s.quarter === sentQuarter) return;
    room?.send({ type: "turn", quarters: wrapQuarter(s.quarter - sentQuarter) });
    sentQuarter = s.quarter;
  });
}

function recalibrate(): void {
  if (!sample || !flat) return;
  tracker.calibrate(sample);
  calibrated = true;
  sentQuarter = 0;
}

const toTile = (p: Vec): Vec => ({ x: (p.x / innerWidth) * W, y: (p.y / innerHeight) * H });

/** 點在某一邊的中段附近，就當成要接這一邊。 */
function edgeAt(p: Vec): Edge | null {
  const near = 40;
  const midX = Math.abs(p.x / innerWidth - 0.5) < 0.22;
  const midY = Math.abs(p.y / innerHeight - 0.5) < 0.22;
  const side = midX && p.y < near ? 0 : midY && p.x > innerWidth - near ? 1 : midX && p.y > innerHeight - near ? 2 : midY && p.x < near ? 3 : null;
  return side === null ? null : (wrapQuarter(side + Math.round(screenAngle() / 90)) as Edge);
}

const sendCrossing = (kind: "entry" | "exit") => (c: Parameters<Parameters<typeof watchSwipes>[0]["onExit"]>[0]) =>
  room?.send({
    type: "crossing",
    kind,
    crossing: { ...c, t: room.toServerTime(c.t), startedAt: room.toServerTime(c.startedAt) },
  });

watchSwipes({
  isActive: () => !!room && document.body.dataset.phase === "playing",
  onEntry: sendCrossing("entry"),
  onExit: sendCrossing("exit"),
  onTap(at) {
    const edge = edgeAt(at);
    if (edge !== null) {
      room?.send({ type: "tap-edge", edge });
      navigator.vibrate?.(15);
    } else if (state?.game === "tank") {
      room?.send({ type: "move", ...toTile(at) });
    }
  },
  claim(at) {
    if (state?.game !== "tank" || !duo) return false;
    const tank = state.tanks[duo.you];
    return Math.hypot((tank.x / W) * innerWidth - at.x, (tank.y / H) * innerHeight - at.y) < 56;
  },
  onDrag(at, released) {
    if (state?.game !== "tank" || !duo) return;
    const p = toTile(at);
    const tank = state.tanks[duo.you];
    if (!released) {
      aim = p;
      return;
    }
    if (aim && Math.hypot(p.x - tank.x, p.y - tank.y) > 8) room?.send({ type: "fire", dx: p.x - tank.x, dy: p.y - tank.y });
    aim = null;
  },
});

// ---------- 按鈕 ----------

function showError(message: string): void {
  setText("error", message);
  $("error").hidden = false;
}

$("solo").addEventListener("click", startSolo);
$("create").addEventListener("click", () => join(newRoomCode(), true));
$("join-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const value = $<HTMLInputElement>("join-code").value.trim().toUpperCase();
  if (ROOM_PATTERN.test(value)) join(value, false);
  else showError("房間碼是 4 個英文字母或數字，請再確認一次。");
});
$("ready").addEventListener("click", () => room?.send({ type: "ready" }));
$("turn").addEventListener("click", () => {
  if (solo) solo.turnMine();
  else room?.send({ type: "turn", quarters: 1 });
});
$("again").addEventListener("click", () => {
  const next = state?.game === "puzzle" && state.phase === "won" && state.level + 1 < LEVELS.length;
  if (room) room.send({ type: next ? "next" : "restart" });
  else if (next) {
    act(state!, { type: "next" });
    const keep = state!;
    startSolo();
    state = keep;
  } else startSolo();
});

describeGame();
setText("solo-rule", GAMES[game].solo);
if (ROOM_PATTERN.test(invited)) {
  $<HTMLInputElement>("join-code").value = invited;
  document.body.dataset.invited = "true";
  setText("game-name", "加入遊戲");
  setText("tagline", "朋友邀你一起玩。按「加入」，再把兩支手機放到桌上。");
}
watchRotationLock($("rotated"));
show("menu");
requestAnimationFrame(frame);

// 只在開發伺服器提供，讓自動測試讀得到遊戲狀態；正式版不會包含。
if (import.meta.env.DEV) Object.assign(window, { debug: { state: () => state, table: () => solo } });
