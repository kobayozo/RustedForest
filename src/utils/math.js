export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

// フレームレート非依存の指数減衰補間
export function damp(current, target, lambda, dt) {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}

// 角度(ラジアン)のラップアラウンドを考慮した減衰補間
export function dampAngle(current, target, lambda, dt) {
  const diff = Math.atan2(Math.sin(target - current), Math.cos(target - current));
  return current + diff * (1 - Math.exp(-lambda * dt));
}

/** 同方向の連続ヒットは加算を弱め、速度は cap で頭打ちにする */
export function accumulateKnockback(current, incoming, cap) {
  if (!incoming || incoming.lengthSq() < 1e-8) return;
  const same = current.lengthSq() > 0.05 && current.dot(incoming) > 0;
  current.addScaledVector(incoming, same ? 0.22 : 1);
  if (current.length() > cap) current.setLength(cap);
}
