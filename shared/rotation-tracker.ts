import { nearestQuarter, wrap180 } from "./angle.ts";

export const TUNING = {
  /** 判定靜止所看的時間長度（毫秒）。 */
  settleMs: 300,
  /** 這段時間內角度變動小於此值才算靜止。 */
  stillDeg: 3,
  /** 前後左右傾斜小於此值才算平放。 */
  flatDeg: 20,
  /** 距離最近的 90 度倍數在此範圍內才吸附。 */
  snapDeg: 25,
  /** 靜止時每秒最多修正多少度漂移。刻意很慢，免得把慢慢轉動誤當成漂移。 */
  driftFixDegPerSec: 0.5,
};

export interface Sample {
  /** DeviceOrientationEvent 的三個角度。alpha 從上方看是逆時針為正。 */
  alpha: number;
  beta: number;
  gamma: number;
  /** 毫秒。 */
  t: number;
}

export interface TrackerState {
  /** 修正漂移後、相對於對準方向的角度。 */
  angle: number;
  /** 未修正漂移的角度，用來觀察感測器本身的誤差。 */
  rawAngle: number;
  flat: boolean;
  still: boolean;
  /** 已確定的方向（順時針轉了幾個 90 度）。 */
  quarter: number;
  /** 平放靜止，但角度離 90 度倍數太遠，無法判定。 */
  ambiguous: boolean;
}

/** 把陀螺儀讀數變成「目前轉到哪一個 90 度方向」。 */
export class RotationTracker {
  private rawZero = 0;
  private zero = 0;
  private quarter = 0;
  private window: Sample[] = [];
  private last: Sample | null = null;

  calibrate(sample: Sample): void {
    this.rawZero = sample.alpha;
    this.zero = sample.alpha;
    this.quarter = 0;
    this.window = [];
    this.last = null;
  }

  update(s: Sample): TrackerState {
    // 中斷太久（切到別的 App）後，舊資料不能拿來判定靜止。
    if (this.last && s.t - this.last.t > 1000) this.window = [];
    const dt = this.last ? Math.min(s.t - this.last.t, 100) : 0;
    this.last = s;

    this.window.push(s);
    while (this.window.length > 2 && this.window[1].t <= s.t - TUNING.settleMs) {
      this.window.shift();
    }
    const covered = s.t - this.window[0].t >= TUNING.settleMs;
    const flat = this.window.every(
      (w) => Math.abs(w.beta) < TUNING.flatDeg && Math.abs(w.gamma) < TUNING.flatDeg,
    );
    const offsets = this.window.map((w) => wrap180(w.alpha - s.alpha));
    const still = covered && Math.max(...offsets) - Math.min(...offsets) < TUNING.stillDeg;

    let angle = wrap180(this.zero - s.alpha);
    let ambiguous = false;
    if (flat && still) {
      const q = nearestQuarter(angle);
      const error = wrap180(angle - q * 90);
      if (Math.abs(error) <= TUNING.snapDeg) {
        this.quarter = q;
        const step = (TUNING.driftFixDegPerSec * dt) / 1000;
        this.zero -= Math.sign(error) * Math.min(Math.abs(error), step);
        angle = wrap180(this.zero - s.alpha);
      } else {
        ambiguous = true;
      }
    }
    return {
      angle,
      rawAngle: wrap180(this.rawZero - s.alpha),
      flat,
      still,
      quarter: this.quarter,
      ambiguous,
    };
  }
}
