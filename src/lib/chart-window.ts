export const LIVE_WINDOW_MS = 24 * 60 * 60 * 1000;

export function liveWindow(now: number): [number, number] {
  return [now - LIVE_WINDOW_MS, now];
}

export function pointsInWindow<T extends { timestamp: number }>(points: T[], domain: [number, number]): T[] {
  return points.filter((point) => point.timestamp * 1000 >= domain[0] && point.timestamp * 1000 <= domain[1]);
}

export function zoomedTimeWindow(domain: [number, number], scale: number, offset: number, width: number): [number, number] {
  const span = domain[1] - domain[0];
  return [domain[0] + (-offset / scale / width) * span, domain[0] + ((width - offset) / scale / width) * span];
}