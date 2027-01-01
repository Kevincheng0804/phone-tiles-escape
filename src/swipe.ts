import qrcode from "qrcode-generator";
import { ROOM_ALPHABET, ROOM_PATTERN, type ServerMessage } from "../shared/protocol.ts";
import { edgeTable, passed, REASON_TEXT, swipeReport } from "../shared/report.ts";
import { otherSlot } from "../shared/session.ts";
import { wrapQuarter } from "../shared/angle.ts";
import { $, copyText, displayMode, goFullscreen, keepAwake, screenAngle, watchRotationLock } from "./device.ts";
import { RoomClient } from "./room.ts";
import { watchSwipes } from "./touch.ts";
import "./style.css";

type State = Extract<ServerMessage, { type: "state" }>;

let room: RoomClient | null = null;
let code = "";
let state: State | null = null;
let connected = false;
let report = "";

function newCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return [...bytes].map((b) => ROOM_ALPHABET[b % ROOM_ALPHABET.length]).join("");
}

function join(next: string): void {
  code = next;
  keepAwake();
  void goFullscreen().then(sendInfo);
  history.replaceState(null, "", `?room=${code}`);
  sessionStorage.setItem("room", code);

  const url = `${location.origin}/swipe?room=${code}`;
  const qr = qrcode(0, "M");
  qr.addData(url);
  qr.make();
  $("qr").innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  $("code").textContent = code;

  room = new RoomClient(code, {
    onState(next) {
      state = next;
      render();
    },
    onConnection(now) {
      connected = now;
      if (now) sendInfo();
      render();
    },
    onRefused(reason) {
      room = null;
      state = null;
      sessionStorage.removeItem("room");
      history.replaceState(null, "", location.pathname);
      showError(reason === "full" ? `房間 ${code} 已經有兩支手機了。` : "這個房間已在另一個分頁開啟。");
      render();
    },
  });
  render();
}

function sendInfo(): void {
  room?.send({
    type: "info",
    info: {
      ua: navigator.userAgent,
      display: displayMode(),
      width: window.innerWidth,
      height: window.innerHeight,
    },
  });
}

function showError(message: string): void {
  $("error").textContent = message;
  $("error").hidden = false;
}

function render(): void {
  const session = state?.session;
  const online = !!state?.online.A && !!state?.online.B;
  const screenName = !room ? "join" : !session || session.phase === "lobby" ? "lobby" : session.phase;
  document.body.dataset.phase = screenName;
  $("offline").hidden = !room || connected;
  $("edge").hidden = screenName !== "testing";
  if (!state || !session) return;

  const me = state.you;
  $("slot").textContent = me;
  $("lobby-status").textContent = online ? "兩支手機都連上了" : "等另一支手機加入";
  $<HTMLButtonElement>("full").disabled = !online;
  $<HTMLButtonElement>("quick").disabled = !online;

  if (session.phase === "testing" && session.trial) {
    const { from, edges, sameLayout } = session.trial;
    const sending = from === me;
    const ok = session.results.filter((r) => r.ok).length;
    $("progress").textContent = `第 ${session.index + 1} / ${session.total} 次，成功 ${ok}`;

    const edge = $("edge");
    edge.dataset.side = String(wrapQuarter(edges[me] - Math.round(screenAngle() / 90)));
    edge.dataset.role = session.armed ? (sending ? "out" : "in") : "place";

    const last = session.results.at(-1);
    $("last").textContent = last ? (last.ok ? "上一次：接上了" : `上一次：${REASON_TEXT[last.reason!]}`) : "";
    $("last").dataset.ok = String(last?.ok ?? "");
    $("prompt").textContent = !online
      ? "另一支手機斷線了"
      : session.armed
        ? sending
          ? `從這裡滑到 ${otherSlot(me)}`
          : `從 ${otherSlot(me)} 滑過來`
        : "把兩條亮邊貼在一起";
    $("hint").textContent =
      session.notice ||
      (session.armed
        ? sameLayout
          ? "不用重新擺放，反方向再滑一次"
          : "手指不要離開，一口氣滑過交界"
        : "兩邊的中間對齊，擺好後按下面的按鈕");
    $("arm").hidden = session.armed;
    $("nothing").hidden = !session.armed;
    $("undo").hidden = session.results.length === 0;
  }

  if (session.phase === "done") {
    const ok = session.results.filter((r) => r.ok).length;
    const pass = passed(session.results);
    $("verdict").textContent = pass ? "通過" : "未通過";
    $("verdict").dataset.ok = String(pass);
    $("score").textContent = `${ok} / ${session.total}`;
    $("edges").replaceChildren(
      ...edgeTable(session.results).map((r) => {
        const row = document.createElement("tr");
        for (const text of [`${r.slot} ${r.edge}邊`, r.exit, r.entry]) {
          row.append(Object.assign(document.createElement("td"), { textContent: text }));
        }
        return row;
      }),
    );
    report = swipeReport(session, state.devices, new Date().toLocaleString("zh-TW"));
    $("report").textContent = report;
  }
}

const flash = (name: string) => {
  const el = $("edge");
  el.classList.remove("hit");
  void el.offsetWidth;
  el.classList.add("hit");
  $("rtt").textContent = `${name}，連線延遲 ${Math.round(room?.rtt ?? 0)} 毫秒`;
};

watchSwipes({
  isActive: () => document.body.dataset.phase === "testing",
  onEntry: (c) => sendCrossing("entry", c),
  onExit: (c) => sendCrossing("exit", c),
  onCancel: () => room?.send({ type: "system-gesture", kind: "touchcancel" }),
});

function sendCrossing(kind: "entry" | "exit", c: Parameters<Parameters<typeof watchSwipes>[0]["onExit"]>[0]): void {
  if (!room) return;
  room.send({
    type: "crossing",
    kind,
    crossing: { ...c, t: room.toServerTime(c.t), startedAt: room.toServerTime(c.startedAt) },
  });
  flash(kind === "entry" ? "偵測到滑入" : "偵測到滑出");
}

// 測試中離開頁面，通常是滑動觸發了返回或回主畫面。
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") room?.send({ type: "system-gesture", kind: "離開頁面" });
});

$("create").addEventListener("click", () => join(newCode()));
$("join-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const value = $<HTMLInputElement>("join-code").value.trim().toUpperCase();
  if (ROOM_PATTERN.test(value)) join(value);
  else showError("房間碼是 4 個英文字母或數字，請再確認一次。");
});
$("full").addEventListener("click", () => room?.send({ type: "start", mode: "full" }));
$("quick").addEventListener("click", () => room?.send({ type: "start", mode: "quick" }));
$("arm").addEventListener("click", () => room?.send({ type: "arm" }));
$("nothing").addEventListener("click", () => room?.send({ type: "nothing" }));
$("undo").addEventListener("click", () => room?.send({ type: "undo" }));
$("again").addEventListener("click", () => room?.send({ type: "start", mode: state!.session.mode }));
$("copy").addEventListener("click", (e) => void copyText(report, e.currentTarget as HTMLButtonElement));
window.addEventListener("resize", () => {
  sendInfo();
  render();
});
watchRotationLock($("rotated"));

// 掃 QR code 進來時先填好房間碼；全螢幕和螢幕喚醒都需要使用者點一下才能啟用。
const invited = new URLSearchParams(location.search).get("room")?.toUpperCase() ?? "";
if (ROOM_PATTERN.test(invited)) {
  $<HTMLInputElement>("join-code").value = invited;
  // 測試中被系統手勢帶離頁面再回來時，直接接回原本的房間。
  if (sessionStorage.getItem("room") === invited) join(invited);
}
render();
