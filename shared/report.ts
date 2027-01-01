import { EDGE_NAMES } from "./swipe.ts";
import { otherSlot, type FailReason, type Result, type SessionView, type Slot } from "./session.ts";
import type { DeviceInfo } from "./protocol.ts";

export const REASON_TEXT: Record<FailReason, string> = {
  "wrong-edge": "接上了，但判斷成別的邊",
  "no-entry": "只偵測到滑出，沒偵測到滑入",
  "no-exit": "只偵測到滑入，沒偵測到滑出",
  mismatch: "時間或方向對不起來",
  interrupted: "被系統手勢中斷",
  nothing: "完全沒反應",
};

export const PASS_RATE = 0.9;

export const passed = (results: Result[]): boolean =>
  results.length > 0 && results.filter((r) => r.ok).length >= Math.ceil(results.length * PASS_RATE);

function stats(values: number[]): string {
  if (values.length === 0) return "無資料";
  const s = [...values].sort((a, b) => a - b).map(Math.round);
  return `最小 ${s[0]}，中位 ${s[Math.floor(s.length / 2)]}，最大 ${s[s.length - 1]}`;
}

/** 依「哪支手機的哪一邊」統計滑出與滑入的成功次數。 */
export function edgeTable(results: Result[]): { slot: Slot; edge: string; exit: string; entry: string }[] {
  const rows = [];
  for (const slot of ["A", "B"] as const) {
    for (let e = 0; e < 4; e++) {
      const at = results.filter((r) => r.trial.edges[slot] === e);
      if (at.length === 0) continue;
      const count = (list: Result[]) => `${list.filter((r) => r.ok).length}/${list.length}`;
      rows.push({
        slot,
        edge: EDGE_NAMES[e],
        exit: count(at.filter((r) => r.trial.from === slot)),
        entry: count(at.filter((r) => r.trial.from !== slot)),
      });
    }
  }
  return rows;
}

export function swipeReport(
  session: SessionView,
  devices: Partial<Record<Slot, DeviceInfo>>,
  date: string,
): string {
  const { results } = session;
  const ok = results.filter((r) => r.ok);
  const lines = [
    `滑動拼接測試 ${date}（${session.mode === "full" ? "完整" : "快速"}）`,
    `成功 ${ok.length}/${results.length}，${passed(results) ? "通過" : "未通過"}`,
    `系統手勢 ${session.systemGestures.length} 次` +
      (session.systemGestures.length
        ? `：${session.systemGestures.map((g) => `${g.slot} ${g.kind}`).join("、")}`
        : ""),
    `時間差（毫秒）：${stats(ok.map((r) => r.match!.gapMs))}`,
    `方向誤差（度）：${stats(ok.map((r) => Math.abs(r.match!.residual)))}`,
    "",
    "各邊成功次數（滑出、滑入）",
    ...edgeTable(results).map((r) => `${r.slot} ${r.edge}邊：${r.exit}、${r.entry}`),
  ];
  const failures = results.flatMap((r, i) => {
    if (r.ok) return [];
    const { from, edges } = r.trial;
    const to = otherSlot(from);
    const seen = r.match ? `（判斷為 ${EDGE_NAMES[r.match.exitEdge]}→${EDGE_NAMES[r.match.entryEdge]}）` : "";
    const timing =
      r.reason === "mismatch" && r.exit && r.entry ? `（時間差 ${Math.round(r.entry.t - r.exit.t)} 毫秒）` : "";
    return [
      `#${i + 1} ${from}${EDGE_NAMES[edges[from]]}→${to}${EDGE_NAMES[edges[to]]}：${REASON_TEXT[r.reason!]}${seen}${timing}`,
    ];
  });
  if (failures.length) lines.push("", "失敗紀錄", ...failures);
  lines.push("");
  for (const slot of ["A", "B"] as const) {
    const d = devices[slot];
    if (d) lines.push(`${slot}：${d.width}×${d.height}，${d.display}，${d.ua}`);
  }
  return lines.join("\n");
}
