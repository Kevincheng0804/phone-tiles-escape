import type { Crossing } from "./swipe.ts";
import type { Mode, SessionView, Slot } from "./session.ts";

export interface DeviceInfo {
  ua: string;
  /** browser、standalone（主畫面捷徑）或 fullscreen。 */
  display: string;
  width: number;
  height: number;
}

export type ClientMessage =
  | { type: "ping"; t0: number }
  | { type: "info"; info: DeviceInfo }
  | { type: "start"; mode: Mode }
  | { type: "arm" }
  | { type: "crossing"; kind: "exit" | "entry"; crossing: Crossing }
  | { type: "system-gesture"; kind: string }
  | { type: "nothing" }
  | { type: "undo" };

export type ServerMessage =
  | { type: "pong"; t0: number; serverTime: number }
  | {
      type: "state";
      you: Slot;
      online: Record<Slot, boolean>;
      devices: Partial<Record<Slot, DeviceInfo>>;
      session: SessionView;
    };

/** 不含容易看錯的字（I、L、O、0、1）。 */
export const ROOM_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const ROOM_PATTERN = /^[A-HJKMNP-Z2-9]{4}$/;
