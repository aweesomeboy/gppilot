export type RangeValue = { min: string; max: string };
export type ListFilters = { ranges: Record<string, RangeValue>; membership: string; profitable: boolean; skill: string };
export const emptyFilters = (): ListFilters => ({ ranges: {}, membership: "all", profitable: false, skill: "all" });

export function rangeBound(value: string | undefined) {
  if (!value?.trim()) return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

/** Unknown values cannot satisfy an active range; bounds are inclusive. */
export function matchesRanges(values: Record<string, unknown>, ranges: ListFilters["ranges"]) {
  return Object.entries(ranges).every(([key, range]) => {
    const min = rangeBound(range.min), max = rangeBound(range.max);
    if (min == null && max == null) return true;
    const value = values[key];
    return typeof value === "number" && Number.isFinite(value) && (min == null || value >= min) && (max == null || value <= max);
  });
}

export function matchesMembership(members: boolean, choice: string) {
  return choice === "all" || (choice === "p2p" ? members : !members);
}

export function recipeSkills(skill: string | undefined) {
  return (skill ?? "").split(" + ").flatMap((part) => {
    const match = part.match(/^([A-Za-z]+) (\d+)/);
    return match?.[1] && match[2] ? [{ name: match[1], level: Number(match[2]) }] : [];
  });
}