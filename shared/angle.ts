// 角度一律用「順時針為正」的度數，從正上方看桌面。

/** 收斂到 (-180, 180]。 */
export function wrap180(deg: number): number {
  const d = ((deg % 360) + 360) % 360;
  return d > 180 ? d - 360 : d;
}

/** 0 到 3 的四分之一圈數。 */
export function wrapQuarter(q: number): number {
  return ((q % 4) + 4) % 4;
}

export function nearestQuarter(deg: number): number {
  return wrapQuarter(Math.round(deg / 90));
}
