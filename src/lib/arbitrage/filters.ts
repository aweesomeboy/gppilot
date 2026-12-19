export type MinimumFilterResult = { value: number; error: null } | { value: null; error: string };

export function parseMinimumFilter(
  raw: string,
  label: string,
  integer = false,
): MinimumFilterResult {
  const value = raw.trim() === "" ? 0 : Number(raw);
  if (!Number.isFinite(value)) return { value: null, error: `${label} must be a finite number.` };
  if (value < 0) return { value: null, error: `${label} cannot be negative.` };
  if (integer && !Number.isSafeInteger(value))
    return { value: null, error: `${label} must be a whole number.` };
  return { value, error: null };
}
