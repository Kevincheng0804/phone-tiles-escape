// 各測試頁共用的手機功能。

export const $ = <T extends HTMLElement = HTMLElement>(id: string): T =>
  document.getElementById(id) as T;

/** 畫面相對於機身被自動旋轉了幾度；鎖定直向時是 0。 */
export function screenAngle(): number {
  return screen.orientation?.angle ?? (((window as { orientation?: number }).orientation ?? 0) + 360) % 360;
}

export function displayMode(): string {
  if (document.fullscreenElement) return "fullscreen";
  if (matchMedia("(display-mode: fullscreen)").matches) return "fullscreen";
  if (matchMedia("(display-mode: standalone)").matches) return "standalone";
  return "browser";
}

/** 測試中不讓螢幕變暗。必須由點按觸發。 */
export function keepAwake(): void {
  const request = () => navigator.wakeLock?.request("screen").catch(() => {});
  void request();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void request();
  });
}

/** Android 進入全螢幕並鎖定直向；iPhone 不支援時不做任何事。 */
export async function goFullscreen(): Promise<void> {
  try {
    await document.documentElement.requestFullscreen({ navigationUI: "hide" });
    await (screen.orientation as unknown as { lock(o: string): Promise<void> }).lock("portrait");
  } catch {
    // 不支援就維持原狀，測試仍可進行。
  }
}

/** 畫面被自動旋轉時顯示提醒。 */
export function watchRotationLock(banner: HTMLElement): void {
  const check = () => (banner.hidden = screenAngle() === 0);
  check();
  screen.orientation?.addEventListener?.("change", check);
  window.addEventListener("resize", check);
}

export async function copyText(text: string, button: HTMLButtonElement): Promise<void> {
  const label = button.textContent;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = "已複製";
  } catch {
    button.textContent = "無法複製，請長按下方文字";
  }
  setTimeout(() => (button.textContent = label), 2000);
}
