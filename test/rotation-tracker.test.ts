import { describe, expect, it } from "vitest";
import { RotationTracker, type TrackerState } from "../shared/rotation-tracker.ts";

/** 模擬一支放在桌上的手機。heading 以順時針為正，drift 是感測器每秒的漂移。 */
class FakePhone {
  tracker = new RotationTracker();
  t = 0;
  heading = 0;
  drift = 0;
  tilt = 0;
  state!: TrackerState;

  constructor(private readonly start = 350) {
    this.tracker.calibrate(this.sample());
  }
  private sample() {
    const noise = Math.sin(this.t) * 0.2;
    const alpha = this.start - this.heading + (this.drift * this.t) / 1000 + noise;
    return { alpha: ((alpha % 360) + 360) % 360, beta: this.tilt, gamma: 0, t: this.t };
  }
  run(ms: number, turn = 0) {
    const steps = Math.round(ms / 16);
    for (let i = 0; i < steps; i++) {
      this.t += 16;
      this.heading += turn / steps;
      this.state = this.tracker.update(this.sample());
    }
    return this.state;
  }
}

describe("RotationTracker", () => {
  it("順時針轉 90 度算一格，逆時針轉 180 度後是第三格", () => {
    const p = new FakePhone();
    p.run(600, 90);
    expect(p.run(500).quarter).toBe(1);
    p.run(600, -180);
    expect(p.run(500).quarter).toBe(3);
  });

  it("轉動途中不改變方向，停下來才判定", () => {
    const p = new FakePhone();
    expect(p.run(800, 80).quarter).toBe(0);
    expect(p.run(500).quarter).toBe(1);
  });

  it("拿起來傾斜時不判定", () => {
    const p = new FakePhone();
    p.tilt = 50;
    p.run(600, 90);
    expect(p.run(1000).quarter).toBe(0);
    p.tilt = 0;
    expect(p.run(500).quarter).toBe(1);
  });

  it("停在 45 度附近時回報無法判定", () => {
    const p = new FakePhone();
    p.run(600, 45);
    const s = p.run(500);
    expect(s.quarter).toBe(0);
    expect(s.ambiguous).toBe(true);
  });

  it("五分鐘漂移 60 度仍維持正確方向", () => {
    const p = new FakePhone();
    p.drift = 0.2;
    for (let i = 1; i <= 20; i++) {
      p.run(600, 90);
      expect(p.run(14_400).quarter).toBe(i % 4);
    }
    expect(Math.abs(p.state.rawAngle)).toBeGreaterThan(50);
    expect(Math.abs(p.state.angle)).toBeLessThan(3);
  });

  it("慢慢轉 90 度不會被當成漂移吃掉", () => {
    const p = new FakePhone();
    p.run(15_000, 90);
    expect(p.run(500).quarter).toBe(1);
  });
});
