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

export function nearestChartPoint<T extends { t: number }>(points: T[], time: number, domain: [number, number]): T | undefined {
  let nearest: T | undefined;
  for (const point of points) {
    if (point.t < domain[0] || point.t > domain[1]) continue;
    if (!nearest || Math.abs(point.t - time) < Math.abs(nearest.t - time)) nearest = point;
  }
  return nearest;
}

export function visiblePriceDomain(points: { t: number; high: number | null; low: number | null }[], domain: [number, number], showBuy = true, showSell = true): [number, number] | undefined {
  const values = points.filter((point) => point.t >= domain[0] && point.t <= domain[1])
    .flatMap((point) => [showBuy ? point.high : null, showSell ? point.low : null])
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  if (!values.length) return undefined;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const padding = Math.max((max - min) * 0.08, max * 0.0001, 1);
  return [Math.max(0, min - padding), max + padding];
}