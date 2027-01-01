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
const ROOM_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const ROOM_PATTERN = /^[A-HJKMNP-Z2-9]{4}$/;

export function newRoomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return [...bytes].map((b) => ROOM_ALPHABET[b % ROOM_ALPHABET.length]).join("");
}
